import { closeMCPClient } from "../../client.js";
import {
  type BlankDetail,
  type BrandDNA,
  type CatalogProduct,
  type CreditCost,
  type DesignScreening,
  type GarmentColor,
  type ListingChannel,
  type MockupGender,
  type MockupKind,
  type MockupQuality,
  type ProductVideoChannel,
  checkCredits,
  generateDesign,
  generateMockup,
  generateProductVideo,
  getBlank,
  getBrandDNA,
  listBlanks,
  listCosts,
  listIntegrations,
  listMockups,
  waitForDesign,
  waitForMockup,
  waitForProductVideo,
} from "../../servers/vaybel/index.js";
import {
  dashboardUrl as buildDashboardUrl,
  isDirectRun,
  looksLikeUuid,
  parsePositiveInt,
  preflightEnvironment,
  readValue,
} from "../shared.js";

const DEFAULT_CATEGORY = "shirt";
const DEFAULT_LIMIT = 10;
const DEFAULT_DESIGN_TIMEOUT = 600;
const DEFAULT_MOCKUP_TIMEOUT = 300;
const DEFAULT_PRODUCT_VIDEO_TIMEOUT = 600;
// Design generation can transiently fail server-side. Retry failed non-screened
// runs a bounded number of times; never retry timeouts or screened prompts.
const DESIGN_ATTEMPTS = 3;
const DESIGN_RETRY_BACKOFF_MS = 5000;
const FLAT_MOCKUP_COUNT = 2;
const VTO_MOCKUP_COUNT = 3;
const DETAIL_CLOSEUP_COUNT = 3;
const LISTING_MINIMUM_MOCKUPS = 5;

const DEFAULT_CREDIT_COSTS = {
  ai_generate: 5,
  product_flat_pro: 2,
  detail_closeup: 2,
  vto_mockup: 2,
  shoppable_video: 20,
} as const;

export interface CreditSchedule {
  ai_generate: number;
  product_flat_pro: number;
  detail_closeup: number;
  vto_mockup: number;
  shoppable_video: number;
}

export interface Options {
  prompt: string;
  product?: string;
  color?: string;
  trendMatchUuid?: string;
  category?: string;
  technique?: string;
  search?: string;
  quality: MockupQuality;
  listingChannels: ListingChannel[];
  limit: number;
  designTimeoutSec: number;
  mockupTimeoutSec: number;
  productVideoTimeoutSec: number;
  json: boolean;
}

export interface LaunchSummary {
  product: CatalogProduct | { uuid: string; title: string };
  design: {
    id: string;
    image_url: string | null;
    garment_color: GarmentColor | null;
    garment_color_names?: string[];
    color_note?: string | null;
    requested_color?: string;
  };
  mockup_plan: MockupPlanSummary;
  product_video_plan: ProductVideoPlanSummary;
  mockups: Array<{
    id: string;
    external_key: string;
    image_url: string | null;
    status: string;
  }>;
  product_videos: Array<{
    id: string;
    channel: string;
    video_type: string;
    video_url: string | null;
    aspect_ratio: string;
    status: string;
  }>;
  dashboard_url: string;
}

export interface MockupPlan {
  kinds: MockupKind[];
  audience_key: string;
  audience_label: string;
  gender?: MockupGender;
  expected_count: number;
  detail_closeups: "included" | "skipped_for_aop";
}

export interface MockupPlanSummary extends MockupPlan {
  listing_minimum: number;
  completed_count: number;
  listing_ready: boolean;
}

export interface ProductVideoPlan {
  listing_channels: ListingChannel[];
  video_channels: ProductVideoChannel[];
  skipped_channels: ListingChannel[];
  expected_count: number;
}

export interface ProductVideoPlanSummary extends ProductVideoPlan {
  completed_count: number;
  skipped_reason: string | null;
}

export interface LaunchRuntimeOptions {
  retryBackoffMs?: number;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  try {
    const summary = await launchProduct(options);
    if (options.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(renderMarkdown(summary));
    }
  } finally {
    await closeMCPClient();
  }
}

export async function launchProduct(
  options: Options,
  runtime: LaunchRuntimeOptions = {},
): Promise<LaunchSummary> {
  preflightEnvironment();

  if (options.listingChannels.length) {
    await preflightListingChannels(options.listingChannels);
  }

  const [brand, product, creditSchedule] = await Promise.all([
    getBrandDNA(),
    resolveProduct(options),
    loadCreditSchedule(),
  ]);
  const color = options.color ? await resolveColor(product, options.color) : null;
  const mockupPlan = buildMockupPlan(product, brand);
  const productVideoPlan = buildProductVideoPlan(options.listingChannels);
  const requiredCredits = estimateLaunchCredits(
    mockupPlan,
    productVideoPlan,
    options.quality,
    creditSchedule,
  );
  const credits = await checkCredits({ required: requiredCredits });
  if (!credits.sufficient) {
    throw new Error(
      `Insufficient credits: balance=${credits.balance}, required=${credits.required}`,
    );
  }

  const prompt = buildPrompt(options.prompt, brand, product);
  const retryBackoffMs = runtime.retryBackoffMs ?? DESIGN_RETRY_BACKOFF_MS;

  let design: Awaited<ReturnType<typeof waitForDesign>> | undefined;
  let lastDesignFailure = "";
  for (let attempt = 1; attempt <= DESIGN_ATTEMPTS; attempt += 1) {
    const designTask = await generateDesign({
      product_uuid: product.uuid,
      prompt,
      ...(color ? { variant_group_uuid: color.variant_group_uuid } : {}),
      ...(options.trendMatchUuid ? { trend_match_uuid: options.trendMatchUuid } : {}),
    });
    const designHandle = asyncHandle(designTask, "design.generate");
    const candidate = await waitForDesign(designHandle, options.designTimeoutSec);
    if (candidate.status === "complete" && candidate.design_id) {
      design = candidate;
      break;
    }
    if (candidate.screening) {
      throw new Error(formatScreeningError(candidate.screening));
    }
    if (candidate.status !== "failed") {
      throw new Error(
        `Design generation timed out (handle=${designHandle}, status=${candidate.status}, stage=${candidate.stage || "unknown"}). ` +
          "It may still be running in Vaybel; check its status before starting another design.",
      );
    }
    lastDesignFailure = `status=${candidate.status}, stage=${candidate.stage || "unknown"}, error=${candidate.error || "none"}`;
    if (attempt < DESIGN_ATTEMPTS) {
      console.error(
        `design generation attempt ${attempt}/${DESIGN_ATTEMPTS} failed (${lastDesignFailure}); retrying after ${retryBackoffMs}ms`,
      );
      if (retryBackoffMs > 0) {
        await sleep(retryBackoffMs);
      }
    }
  }
  if (!design || !design.design_id) {
    throw new Error(
      `Design did not complete after ${DESIGN_ATTEMPTS} attempts: ${lastDesignFailure}`,
    );
  }

  const mockupTask = await generateMockup({
    design_id: design.design_id,
    kinds: mockupPlan.kinds,
    audience_key: mockupPlan.audience_key,
    ...(mockupPlan.gender ? { gender: mockupPlan.gender } : {}),
    quality: options.quality,
  });

  // handle is null when every requested mockup already existed - nothing to
  // poll; read the finished rows with mockup.list instead. Saved rows keep the
  // image in `image` and are filtered to CREATED, the stored value for finished.
  const existingMockupIds = mockupTask.mockup_ids ?? [];
  const mockups = mockupTask.handle
    ? await (async () => {
        const status = await waitForMockup(mockupTask.handle as string, options.mockupTimeoutSec);
        if (status.status !== "complete") {
          throw new Error(`Mockups did not complete: status=${status.status}`);
        }
        return status.mockups.map((mockup) => ({
          id: mockup.id,
          external_key: mockup.external_key,
          image_url: mockup.image_url,
          status: mockup.status,
        }));
      })()
    : (await listMockups(design.design_id, { status: "CREATED", page_size: 100 })).results
        .filter((mockup) => existingMockupIds.includes(mockup.id))
        .map((mockup) => ({
          id: mockup.id,
          external_key: mockup.external_key ?? "",
          image_url: mockup.image,
          status: "complete" as const,
        }));
  const completedCount = listingReadyMockupCount(mockups);
  if (completedCount < LISTING_MINIMUM_MOCKUPS) {
    throw new Error(
      `Listing mockup minimum not met: expected at least ${LISTING_MINIMUM_MOCKUPS} completed image mockups, got ${completedCount}`,
    );
  }

  const productVideos = await generateListingProductVideos(
    design.design_id,
    productVideoPlan,
    options.productVideoTimeoutSec,
  );

  return {
    product,
    design: {
      id: design.design_id,
      image_url: design.image_url,
      garment_color: design.garment_color ?? null,
      ...(design.garment_color_names?.length
        ? { garment_color_names: design.garment_color_names }
        : {}),
      ...(design.color_note ? { color_note: design.color_note } : {}),
      ...(options.color ? { requested_color: options.color } : {}),
    },
    mockup_plan: {
      ...mockupPlan,
      listing_minimum: LISTING_MINIMUM_MOCKUPS,
      completed_count: completedCount,
      listing_ready: completedCount >= LISTING_MINIMUM_MOCKUPS,
    },
    product_video_plan: {
      ...productVideoPlan,
      completed_count: productVideos.filter(
        (video) => video.status === "complete" && Boolean(video.video_url),
      ).length,
      skipped_reason: productVideoPlan.video_channels.length
        ? null
        : productVideoSkipReason(productVideoPlan),
    },
    mockups,
    product_videos: productVideos,
    dashboard_url: design.url || buildDashboardUrl(`/dashboard/launch-product/${design.design_id}`),
  };
}

async function loadCreditSchedule(): Promise<CreditSchedule> {
  try {
    const response = await listCosts();
    return creditScheduleFromRows(response.costs);
  } catch {
    return { ...DEFAULT_CREDIT_COSTS };
  }
}

export function creditScheduleFromRows(rows: CreditCost[] | undefined): CreditSchedule {
  const schedule: CreditSchedule = { ...DEFAULT_CREDIT_COSTS };
  for (const row of rows || []) {
    if (typeof row.credits !== "number" || !Number.isFinite(row.credits) || row.credits < 0) {
      continue;
    }
    if (row.action === "ai_generate") schedule.ai_generate = row.credits;
    else if (row.action === "product_flat_pro") schedule.product_flat_pro = row.credits;
    else if (row.action === "detail_closeup") schedule.detail_closeup = row.credits;
    else if (row.action === "vto_mockup") schedule.vto_mockup = row.credits;
    else if (row.action === "shoppable_video") schedule.shoppable_video = row.credits;
  }
  return schedule;
}

export function estimateLaunchCredits(
  mockupPlan: MockupPlan,
  productVideoPlan: ProductVideoPlan,
  quality: MockupQuality,
  costs: CreditSchedule = DEFAULT_CREDIT_COSTS,
): number {
  const flatCredits = quality === "standard" ? 0 : FLAT_MOCKUP_COUNT * costs.product_flat_pro;
  const vtoCredits = VTO_MOCKUP_COUNT * costs.vto_mockup;
  const detailCredits =
    mockupPlan.detail_closeups === "included" ? DETAIL_CLOSEUP_COUNT * costs.detail_closeup : 0;
  const videoCredits = productVideoPlan.expected_count * costs.shoppable_video;
  return costs.ai_generate + flatCredits + vtoCredits + detailCredits + videoCredits;
}

export function formatScreeningError(screening: DesignScreening): string {
  const lines = [
    `Request stopped before design generation (${screening.category || screening.decision}; no credits charged): ${screening.message}`,
  ];
  if (screening.question) {
    lines.push(`Question: ${screening.question}`);
  }
  if (screening.alternatives?.length) {
    lines.push("Suggested alternatives (run as a new prompt, do not resend the original):");
    for (const alt of screening.alternatives) {
      lines.push(`- ${alt.label}: ${alt.prompt}`);
    }
  }
  return lines.join("\n");
}

async function resolveProduct(options: Options): Promise<CatalogProduct | BlankDetail> {
  if (options.product) {
    if (looksLikeUuid(options.product)) {
      return (await getBlank({ product_id: options.product })).product;
    }

    const bySku = await listBlanks({
      search: options.product,
      limit: options.limit,
    });
    const exact = bySku.products.find(
      (product) => product.vaybel_sku.toLowerCase() === options.product?.toLowerCase(),
    );
    if (exact) {
      return exact;
    }
    throw new Error(`No catalog product matched --product ${options.product}`);
  }

  const query: {
    search?: string;
    technique?: string;
    category: string;
    limit: number;
  } = {
    category: options.category || DEFAULT_CATEGORY,
    limit: options.limit,
  };
  if (options.search) {
    query.search = options.search;
  }
  if (options.technique) {
    query.technique = options.technique;
  }

  let result = await listBlanks(query);

  if (!result.products[0] && (options.category || "").toLowerCase() === "tee") {
    const teeFallback: {
      search: string;
      technique?: string;
      limit: number;
    } = {
      search: options.search || "tee",
      limit: options.limit,
    };
    if (options.technique) {
      teeFallback.technique = options.technique;
    }
    result = await listBlanks(teeFallback);
  }

  if (!result.products[0]) {
    throw new Error(
      `No catalog products matched category=${options.category || DEFAULT_CATEGORY}, technique=${options.technique || "any"}, search=${options.search || "none"}`,
    );
  }

  if (result.products.length > 1) {
    throw new Error(
      "Several blanks match. Run blank-research, compare suitability and tradeoffs, then pass the selected full UUID with --product before generating.",
    );
  }
  return result.products[0];
}

export async function resolveColor(
  product: CatalogProduct | BlankDetail,
  asked: string,
): Promise<GarmentColor> {
  const existingColors = "colors" in product && Array.isArray(product.colors)
    ? product.colors
    : undefined;
  const colors = existingColors ?? (await getBlank({ product_id: product.uuid })).product.colors;
  if (!Array.isArray(colors)) {
    throw new Error(
      `The Vaybel server did not return garment colors for ${product.title || product.name}. Omit --color or retry after the server updates.`,
    );
  }
  const color = colors.find(({ name }) => name.toLowerCase() === asked.trim().toLowerCase());
  if (!color) {
    const offered = colors.map(({ name }) => name).join(", ") || "none";
    throw new Error(
      `${product.title || product.name} does not come in ${asked}. Colors it can be designed on: ${offered}`,
    );
  }
  return color;
}

export function buildPrompt(prompt: string, brand: BrandDNA, product: CatalogProduct): string {
  const context: string[] = [];
  if (brand.has_brand_kit) {
    if (brand.tone) {
      context.push(`Brand tone: ${brand.tone}`);
    }
    if (brand.colors?.length) {
      context.push(`Brand colors: ${brand.colors.slice(0, 5).join(", ")}`);
    }
    if (brand.brand_description) {
      context.push(`Brand context: ${brand.brand_description.slice(0, 500)}`);
    }
  }
  context.push(`Target blank: ${product.title || product.name || product.uuid}`);
  if (isAopProduct(product)) {
    context.push(
      "AOP direction: create a full-garment, edge-to-edge all-over-print suitable for front and back flats. Avoid a single centered chest graphic unless the user explicitly asks for placement art.",
    );
  }

  return [prompt.trim(), ...context].join("\n\n");
}

export function buildMockupPlan(product: CatalogProduct, brand: BrandDNA): MockupPlan {
  const audience = selectVtoAudience(product, brand);
  if (!audience) {
    throw new Error(
      "Listing-ready mockups require a Brand DNA audience with VTO-compatible gender options. Add or update an audience in Vaybel Brand Kit, then rerun.",
    );
  }

  const kinds: MockupKind[] = ["flat", "vto"];
  const includeDetailCloseups = !isAopProduct(product);
  if (includeDetailCloseups) {
    kinds.push("detail_closeup");
  }

  const plan: MockupPlan = {
    kinds,
    audience_key: audience.key,
    audience_label: audience.label,
    expected_count:
      FLAT_MOCKUP_COUNT + VTO_MOCKUP_COUNT + (includeDetailCloseups ? DETAIL_CLOSEUP_COUNT : 0),
    detail_closeups: includeDetailCloseups ? "included" : "skipped_for_aop",
  };
  if (audience.gender) {
    plan.gender = audience.gender;
  }
  return plan;
}

function selectVtoAudience(
  product: CatalogProduct,
  brand: BrandDNA,
): { key: string; label: string; gender?: MockupGender } | null {
  const audiences = (brand.audiences || []).filter((audience) => audience.key);
  if (!audiences.length) {
    return null;
  }

  const productGenders = normalizedVtoGenders(product.genders);
  for (const audience of audiences) {
    const audienceGenders = normalizedVtoGenders(audience.gender_options);
    if (!audienceGenders.length) {
      continue;
    }

    if (!productGenders.length) {
      return {
        key: audience.key,
        label: audience.label || audience.key,
      };
    }

    const overlap = productGenders.filter((gender) => audienceGenders.includes(gender));
    if (overlap.length) {
      const selection: { key: string; label: string; gender?: MockupGender } = {
        key: audience.key,
        label: audience.label || audience.key,
      };
      const gender = overlap.length === 1 ? overlap[0] : undefined;
      if (gender) {
        selection.gender = gender;
      }
      return selection;
    }
  }

  return null;
}

function normalizedVtoGenders(values: Array<string | undefined> | undefined): MockupGender[] {
  const genders: MockupGender[] = [];
  for (const value of values || []) {
    if (isUnisexGenderValue(value)) {
      for (const gender of ["men", "women"] as const) {
        if (!genders.includes(gender)) {
          genders.push(gender);
        }
      }
      continue;
    }

    const normalized = normalizeVtoGender(value);
    if (normalized && !genders.includes(normalized)) {
      genders.push(normalized);
    }
  }
  return genders;
}

function isUnisexGenderValue(value: string | undefined): boolean {
  return /^(unisex|all[-_\s]?gender|all|any)$/i.test((value || "").trim());
}

function normalizeVtoGender(value: string | undefined): MockupGender | null {
  const normalized = (value || "").trim().toLowerCase();
  if (["men", "mens", "men's", "male", "males"].includes(normalized)) {
    return "men";
  }
  if (["women", "womens", "women's", "female", "females", "ladies"].includes(normalized)) {
    return "women";
  }
  return null;
}

function listingReadyMockupCount(mockups: LaunchSummary["mockups"]): number {
  return mockups.filter((mockup) => mockup.status === "complete" && Boolean(mockup.image_url)).length;
}

function buildProductVideoPlan(listingChannels: ListingChannel[]): ProductVideoPlan {
  const videoChannels = unique(
    listingChannels
      .map(productVideoChannelForListingChannel)
      .filter((channel): channel is ProductVideoChannel => Boolean(channel)),
  );
  const skippedChannels = listingChannels.filter(
    (channel) => !productVideoChannelForListingChannel(channel),
  );

  return {
    listing_channels: listingChannels,
    video_channels: videoChannels,
    skipped_channels: skippedChannels,
    expected_count: videoChannels.length,
  };
}

function productVideoChannelForListingChannel(channel: ListingChannel): ProductVideoChannel | null {
  if (channel === "tiktok_shop" || channel === "etsy") {
    return channel;
  }
  return null;
}

const INTEGRATIONS_SETTINGS_PATH = "Dashboard -> Settings -> Integrations";

// When listing channels are requested, verify they are connected before any
// generation runs. A missing sales channel is fatal; a missing fulfillment
// provider only warns, since design and mockups do not need one.
async function preflightListingChannels(listingChannels: ListingChannel[]): Promise<void> {
  const integrations = await listIntegrations();
  const connected = new Set(
    integrations.sales_channels
      .filter((channel) => isConnectedStatus(channel.status))
      .map((channel) => channel.provider),
  );
  const missing = listingChannels.filter((channel) => !connected.has(channel));
  if (missing.length) {
    throw new Error(
      `Requested listing channel(s) not connected: ${missing.join(", ")}. ` +
        `Connect them in ${INTEGRATIONS_SETTINGS_PATH}, then rerun.`,
    );
  }

  const hasFulfillment = integrations.fulfillment_providers.some((provider) =>
    isConnectedStatus(provider.status),
  );
  if (!hasFulfillment) {
    console.error(
      `Warning: no fulfillment provider (Printful or Printify) connected in ${INTEGRATIONS_SETTINGS_PATH}. ` +
        "Design and mockups will still generate, but the listing cannot be fulfilled until you connect one.",
    );
  }
}

// integration.list reports the public "connected" state; the underlying model
// uses "active". Treat either as a live connection.
function isConnectedStatus(status: string): boolean {
  const normalized = (status || "").trim().toLowerCase();
  return normalized === "connected" || normalized === "active";
}

async function generateListingProductVideos(
  designId: string,
  plan: ProductVideoPlan,
  timeoutSec: number,
): Promise<LaunchSummary["product_videos"]> {
  if (!plan.video_channels.length) {
    return [];
  }

  await generateProductVideo({
    design_id: designId,
    channels: plan.video_channels,
  });
  const status = await waitForProductVideo(designId, timeoutSec);
  const requested = new Set<string>(plan.video_channels);
  const videos = status.videos
    .filter((video) => requested.has(video.channel))
    .map((video) => ({
      id: video.id,
      channel: video.channel,
      video_type: video.video_type,
      video_url: video.video_url,
      aspect_ratio: video.aspect_ratio,
      status: video.status,
    }));

  const returned = new Set(videos.map((video) => video.channel));
  const missing = plan.video_channels.filter((channel) => !returned.has(channel));
  const incomplete = videos.filter(
    (video) => video.status !== "complete" || !video.video_url,
  );
  if (missing.length || incomplete.length) {
    const details = [
      ...missing.map((channel) => `${channel}: missing`),
      ...incomplete.map((video) => `${video.channel}: ${video.status}`),
    ]
      .filter(Boolean)
      .join(", ");
    throw new Error(
      `Product videos did not complete for requested listing channels${details ? ` (${details})` : ""}`,
    );
  }

  return videos;
}

function productVideoSkipReason(plan: ProductVideoPlan): string | null {
  if (!plan.listing_channels.length) {
    return "no listing channels requested";
  }
  if (plan.skipped_channels.length) {
    return `no MCP product-video format for ${plan.skipped_channels.join(", ")}`;
  }
  return null;
}

function asyncHandle(result: { handle?: string; task_id?: string }, toolName: string): string {
  const handle = result.handle || result.task_id;
  if (!handle) {
    throw new Error(`${toolName} did not return a polling handle`);
  }
  return handle;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function isAopProduct(product: CatalogProduct): boolean {
  const technique = (product.default_technique || "").toLowerCase();
  const searchable = [
    product.vaybel_sku,
    product.handle,
    product.name,
    product.title,
    product.type,
    product.category,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return (
    technique === "cut-sew" ||
    technique === "direct-to-fabric" ||
    /\baop\b|all[- ]over[- ]print|cut[- ]sew/.test(searchable)
  );
}

export function renderMarkdown(summary: LaunchSummary): string {
  const productTitle = summary.product.title || summary.product.uuid;
  const mockupSections = renderMockupSections(summary.mockups);
  const plan = summary.mockup_plan;
  const productVideoSections = renderProductVideoSections(summary);
  const headerLines = [
    "# Vaybel Launch Summary",
    "",
    `- Product: ${productTitle}`,
    `- Design: ${designLink(summary.design)}`,
  ];

  const colorLine = renderGarmentColorLine(summary.design);
  if (colorLine) {
    headerLines.push(colorLine);
  }
  if (summary.design.color_note) {
    headerLines.push(`- Color note: ${summary.design.color_note}`);
  }

  headerLines.push(
    `- Mockup plan: ${mockupPlanLabel(plan)}`,
    `- Listing-ready mockups: ${plan.completed_count}/${plan.listing_minimum}`,
    `- Product videos: ${productVideoPlanLabel(summary.product_video_plan)}`,
    "",
    "## Mockups",
    mockupSections || "- none",
    "",
    "## Product Videos",
    productVideoSections || "- none",
    "",
    `Continue in dashboard: ${summary.dashboard_url}`,
  );

  return headerLines.join("\n");
}

function renderGarmentColorLine(design: LaunchSummary["design"]): string | null {
  const actual = design.garment_color?.name;
  const requested = design.requested_color?.trim();
  if (actual) {
    if (requested && actual.toLowerCase() !== requested.toLowerCase()) {
      return `- Garment color: ${actual} (requested ${requested})`;
    }
    return `- Garment color: ${actual}`;
  }
  if (requested) {
    return `- Garment color: not reported (requested ${requested})`;
  }
  return null;
}

function mockupPlanLabel(plan: MockupPlanSummary): string {
  const parts = ["front/back product flats", "3 VTO"];
  if (plan.detail_closeups === "included") {
    parts.push("DTG/detail close-ups");
  }
  const audience = plan.gender
    ? `${plan.audience_label} (${plan.audience_key}, ${plan.gender})`
    : `${plan.audience_label} (${plan.audience_key}, server-selected gender)`;
  return `${parts.join(" + ")} via ${audience}`;
}

function productVideoPlanLabel(plan: ProductVideoPlanSummary): string {
  if (!plan.video_channels.length) {
    return `skipped (${plan.skipped_reason || "not requested"})`;
  }
  const targets = plan.video_channels.join(", ");
  const skipped = plan.skipped_channels.length
    ? `; skipped ${plan.skipped_channels.join(", ")}`
    : "";
  return `${plan.completed_count}/${plan.expected_count} for ${targets}${skipped}`;
}

function renderProductVideoSections(summary: LaunchSummary): string {
  if (!summary.product_videos.length) {
    return "";
  }
  return summary.product_videos
    .map((video) => {
      const label = productVideoLabel(video.channel);
      return `- ${assetLink(label, video.video_url, video.id)} (${video.aspect_ratio})`;
    })
    .join("\n");
}

function productVideoLabel(channel: string): string {
  if (channel === "tiktok_shop") return "TikTok Shop product video";
  if (channel === "etsy") return "Etsy product video";
  return titleCase(`${channel} product video`);
}

function designLink(design: LaunchSummary["design"]): string {
  if (!design.image_url) {
    return `Generated design (${design.id})`;
  }
  return `[Generated design](${design.image_url})`;
}

function renderMockupSections(mockups: LaunchSummary["mockups"]): string {
  const grouped = new Map<string, LaunchSummary["mockups"]>();
  for (const mockup of mockups) {
    const section = mockupSection(mockup);
    const current = grouped.get(section) || [];
    current.push(mockup);
    grouped.set(section, current);
  }

  const sectionOrder = ["Product Flats", "Detail Close-Ups", "Virtual Try-On", "Lifestyle"];
  return sectionOrder
    .filter((section) => grouped.has(section))
    .map((section) => {
      const lines = sortMockups(grouped.get(section) || [])
        .map((mockup) => `- ${assetLink(mockupLabel(mockup, section), mockup.image_url, mockup.id)}`)
        .join("\n");
      return [`### ${section}`, lines].join("\n");
    })
    .join("\n\n");
}

function mockupSection(mockup: LaunchSummary["mockups"][number]): string {
  const text = searchableMockupText(mockup);
  if (/(detail|close.?up|closeup|graphic|fabric|construction|collage)/i.test(text)) {
    return "Detail Close-Ups";
  }
  if (/(vto|virtual|try.?on|model|worn|wearing|person)/i.test(text)) {
    return "Virtual Try-On";
  }
  if (/(lifestyle|scene|display|flat.?scene|product.?display)/i.test(text)) {
    return "Lifestyle";
  }
  return "Product Flats";
}

function sortMockups(mockups: LaunchSummary["mockups"]): LaunchSummary["mockups"] {
  const order = ["front", "flat", "back", "side 45", "side", "left", "right"];
  return [...mockups].sort((a, b) => {
    const aText = searchableMockupText(a).toLowerCase();
    const bText = searchableMockupText(b).toLowerCase();
    return orderIndex(aText, order) - orderIndex(bText, order);
  });
}

function orderIndex(text: string, order: string[]): number {
  const index = order.findIndex((part) => text.includes(part));
  return index === -1 ? order.length : index;
}

function mockupLabel(mockup: LaunchSummary["mockups"][number], section: string): string {
  const text = searchableMockupText(mockup);
  if (section === "Product Flats") {
    if (hasToken(text, "front")) return "Front Product Flat Image";
    if (hasToken(text, "back")) return "Back Product Flat Image";
    if (/side.?45/i.test(text)) return "Side 45 Product Flat Image";
    if (hasToken(text, "side")) return "Side Product Flat Image";
    return "Product Flat Image";
  }
  if (hasToken(text, "front")) return "Front";
  if (hasToken(text, "back")) return "Back";
  if (/side.?45/i.test(text)) return "Side 45";
  if (hasToken(text, "side")) return "Side";
  if (hasToken(text, "flat")) return "Flat";
  if (/detail|close.?up|closeup/i.test(text)) return "Detail close-up";
  if (/vto|virtual|try.?on/i.test(text)) return "Virtual try-on";
  if (/lifestyle|scene/i.test(text)) return "Lifestyle";
  return titleCase(assetLabel(mockup.image_url || mockup.external_key, "Mockup"));
}

function searchableMockupText(mockup: LaunchSummary["mockups"][number]): string {
  return [mockup.external_key, mockup.image_url, mockup.id].filter(Boolean).join(" ");
}

function hasToken(value: string, token: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${token}([^a-z0-9]|$)`, "i").test(value);
}

function assetLink(label: string, url: string | null, fallbackId: string): string {
  if (!url) {
    return `${label} (${fallbackId})`;
  }
  return `[${label}](${url})`;
}

function assetLabel(urlOrKey: string | null, fallback: string): string {
  if (!urlOrKey) {
    return fallback;
  }
  const basename = urlOrKey.split("?")[0]?.split("/").pop() || urlOrKey;
  const withoutExt = basename.replace(/\.[a-z0-9]+$/i, "");
  const parts = withoutExt
    .replace(/[a-f0-9]{8,}(-[a-f0-9]{4,})*/gi, "")
    .split(/[_\-\s]+/)
    .filter(Boolean);
  const normalizedParts = parts.map((part) => part.toLowerCase());
  if (
    normalizedParts.length &&
    normalizedParts.every((part) => ["default", "design", "image"].includes(part))
  ) {
    return fallback;
  }
  if (normalizedParts.includes("front")) {
    return "Cropped front placement";
  }
  if (normalizedParts.includes("back")) {
    return "Cropped back placement";
  }
  return parts.length ? titleCase(parts.join(" ")) : fallback;
}

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

export function parseArgs(args: string[]): Options {
  const options: Options = {
    prompt: "",
    quality: "pro",
    listingChannels: [],
    limit: DEFAULT_LIMIT,
    designTimeoutSec: DEFAULT_DESIGN_TIMEOUT,
    mockupTimeoutSec: DEFAULT_MOCKUP_TIMEOUT,
    productVideoTimeoutSec: DEFAULT_PRODUCT_VIDEO_TIMEOUT,
    json: false,
  };

  const promptParts: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg) {
      continue;
    }
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--product") {
      options.product = readValue(args, ++index, arg);
    } else if (arg === "--color") {
      options.color = readValue(args, ++index, arg);
    } else if (arg === "--trend-match") {
      options.trendMatchUuid = readValue(args, ++index, arg);
    } else if (arg === "--category") {
      options.category = readValue(args, ++index, arg);
    } else if (arg === "--technique") {
      options.technique = readValue(args, ++index, arg);
    } else if (arg === "--search") {
      options.search = readValue(args, ++index, arg);
    } else if (arg === "--quality") {
      const quality = readValue(args, ++index, arg);
      if (quality !== "standard" && quality !== "pro") {
        throw new Error(`--quality must be 'pro' or 'standard' (got '${quality}')`);
      }
      options.quality = quality;
    } else if (arg === "--listing-channel" || arg === "--listing-channels") {
      options.listingChannels = unique([
        ...options.listingChannels,
        ...parseListingChannels(readValue(args, ++index, arg)),
      ]);
    } else if (arg === "--limit") {
      options.limit = parsePositiveInt(readValue(args, ++index, arg), arg, 100);
    } else if (arg === "--design-timeout") {
      options.designTimeoutSec = parsePositiveInt(readValue(args, ++index, arg), arg, 3600);
    } else if (arg === "--mockup-timeout") {
      options.mockupTimeoutSec = parsePositiveInt(readValue(args, ++index, arg), arg, 3600);
    } else if (arg === "--product-video-timeout") {
      const timeout = Number(readValue(args, ++index, arg));
      if (!Number.isInteger(timeout) || timeout < 0 || timeout > 3600) {
        throw new Error("--product-video-timeout must be an integer between 0 and 3600");
      }
      options.productVideoTimeoutSec = timeout;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      promptParts.push(arg);
    }
  }

  options.prompt = promptParts.join(" ").trim();
  if (!options.prompt) {
    throw new Error("Prompt is required.");
  }

  return options;
}

function parseListingChannels(value: string): ListingChannel[] {
  const aliases: Record<string, ListingChannel> = {
    tiktok: "tiktok_shop",
    tiktokshop: "tiktok_shop",
    "tiktok-shop": "tiktok_shop",
    tiktok_shop: "tiktok_shop",
    etsy: "etsy",
    shopify: "shopify",
  };
  const channels: ListingChannel[] = [];
  for (const part of value.split(",")) {
    const key = part.trim().toLowerCase().replace(/\s+/g, "_");
    if (!key) {
      continue;
    }
    const channel = aliases[key];
    if (!channel) {
      throw new Error("--listing-channels must contain tiktok_shop, etsy, and/or shopify");
    }
    channels.push(channel);
  }
  if (!channels.length) {
    throw new Error("--listing-channels must contain tiktok_shop, etsy, and/or shopify");
  }
  return unique(channels);
}

if (isDirectRun(import.meta.url)) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`vaybel-launch-product failed: ${message}`);
    process.exitCode = 1;
  });
}
