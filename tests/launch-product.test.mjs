import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { setMCPToolCaller } from "../dist/client.js";
import {
  buildMockupPlan,
  creditScheduleFromRows,
  estimateLaunchCredits,
  launchProduct,
  parseArgs,
  renderMarkdown,
} from "../dist/skills/launch-product/run.js";

const SAMPLE_PRODUCT_UUID = "11111111-1111-4111-8111-111111111111";
const SAMPLE_COLOR_UUID = "22222222-2222-4222-8222-222222222222";
const SAMPLE_TREND_MATCH_UUID = "33333333-3333-4333-8333-333333333333";
const SAMPLE_DESIGN_UUID = "44444444-4444-4444-8444-444444444444";

const savedPat = process.env.VAYBEL_PAT;

afterEach(() => {
  setMCPToolCaller(null);
  if (savedPat === undefined) {
    delete process.env.VAYBEL_PAT;
  } else {
    process.env.VAYBEL_PAT = savedPat;
  }
});

function baseBrand() {
  return {
    has_brand_kit: true,
    brand_description: "Outdoor graphic apparel",
    user_brand_input: "",
    colors: ["#111111", "#F5F0E6"],
    typography: "Bold grotesque",
    tone: "Understated",
    product_types: ["tshirt"],
    logo_url: null,
    logo_description: null,
    audiences: [{ key: "trail_runners", label: "Trail Runners", gender_options: ["men", "women"] }],
  };
}

function baseBlank(extra = {}) {
  return {
    uuid: SAMPLE_PRODUCT_UUID,
    vaybel_sku: "CC-1717",
    handle: "comfort-colors-1717",
    name: "Comfort Colors 1717",
    title: "Comfort Colors 1717 Heavyweight Tee",
    type: "T-SHIRT",
    brand: "Comfort Colors",
    default_technique: "dtg",
    category: "T-Shirts",
    genders: ["unisex"],
    launch_url: "https://vaybel.com/blanks/comfort-colors-1717",
    research: { status: "not_available" },
    colors: [
      { name: "Ivory", hex: "#F3EFE0", variant_group_uuid: SAMPLE_COLOR_UUID },
      { name: "Black", hex: "#111111", variant_group_uuid: "22222222-2222-4222-8222-222222222223" },
    ],
    ...extra,
  };
}

function sampleMockups() {
  return [
    { id: "m1", external_key: "front_flat", image_url: "https://cdn.example/f.png", status: "complete", error: "", stage: "" },
    { id: "m2", external_key: "back_flat", image_url: "https://cdn.example/b.png", status: "complete", error: "", stage: "" },
    { id: "m3", external_key: "vto_front", image_url: "https://cdn.example/vf.png", status: "complete", error: "", stage: "" },
    { id: "m4", external_key: "vto_side", image_url: "https://cdn.example/vs.png", status: "complete", error: "", stage: "" },
    { id: "m5", external_key: "vto_back", image_url: "https://cdn.example/vb.png", status: "complete", error: "", stage: "" },
  ];
}

test("estimateLaunchCredits uses 5 design credits and 0 credits for standard product flats", () => {
  const dtgPlan = buildMockupPlan(baseBlank(), baseBrand());
  const aopPlan = buildMockupPlan(baseBlank({ default_technique: "cut-sew" }), baseBrand());
  const noVideos = { listing_channels: [], video_channels: [], skipped_channels: [], expected_count: 0 };
  const twoVideos = {
    listing_channels: ["tiktok_shop", "etsy"],
    video_channels: ["tiktok_shop", "etsy"],
    skipped_channels: [],
    expected_count: 2,
  };

  assert.equal(estimateLaunchCredits(dtgPlan, noVideos, "pro"), 21); // 5 + 4 + 6 + 6
  assert.equal(estimateLaunchCredits(dtgPlan, noVideos, "standard"), 17); // 5 + 0 + 6 + 6
  assert.equal(estimateLaunchCredits(aopPlan, noVideos, "pro"), 15); // 5 + 4 + 6
  assert.equal(estimateLaunchCredits(aopPlan, twoVideos, "pro"), 55); // 15 + 40

  const custom = creditScheduleFromRows([{ action: "ai_generate", label: "Design", credits: 7 }]);
  assert.equal(custom.ai_generate, 7);
  assert.equal(estimateLaunchCredits(aopPlan, noVideos, "pro", custom), 17);
});

test("parseArgs accumulates repeated --listing-channel flags and validates timeouts", () => {
  const opts = parseArgs([
    "fox",
    "badge",
    "--product",
    SAMPLE_PRODUCT_UUID,
    "--color",
    "Ivory",
    "--trend-match",
    SAMPLE_TREND_MATCH_UUID,
    "--listing-channel",
    "etsy",
    "--listing-channel",
    "tiktok_shop",
  ]);
  assert.equal(opts.prompt, "fox badge");
  assert.equal(opts.color, "Ivory");
  assert.equal(opts.trendMatchUuid, SAMPLE_TREND_MATCH_UUID);
  assert.deepEqual(opts.listingChannels, ["etsy", "tiktok_shop"]);

  assert.throws(() => parseArgs(["fox", "--design-timeout", "abc"]), /--design-timeout/);
  assert.throws(() => parseArgs(["fox", "--mockup-timeout", "0"]), /--mockup-timeout/);
  assert.throws(() => parseArgs(["fox", "--product-video-timeout", "-1"]), /--product-video-timeout/);
});

test("launchProduct reuses single catalog.get_blank call, forwards color & trend_match_uuid, and renders server URL", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  const calls = [];
  setMCPToolCaller(async (name, args) => {
    calls.push({ name, args });
    switch (name) {
      case "brand_dna.get":
        return baseBrand();
      case "catalog.get_blank":
        return { product: baseBlank() };
      case "credits.list_costs":
        return {
          costs: [
            { action: "ai_generate", label: "Design", credits: 5 },
            { action: "product_flat_pro", label: "Flat", credits: 2 },
            { action: "detail_closeup", label: "Detail", credits: 2 },
            { action: "vto_mockup", label: "VTO", credits: 2 },
            { action: "shoppable_video", label: "Video", credits: 20 },
          ],
        };
      case "credits.check":
        return { balance: 25, required: args.required, sufficient: true };
      case "design.generate":
        return { handle: "task-1", status: "pending" };
      case "design.get_generation":
        return {
          status: "complete",
          done: true,
          design_id: SAMPLE_DESIGN_UUID,
          progress: 1,
          stage: "complete",
          image_url: "https://cdn.example/design.png",
          url: `https://vaybel.com/dashboard/launch-product/${SAMPLE_DESIGN_UUID}`,
          error: "",
          garment_color: { name: "Ivory", hex: "#F3EFE0", variant_group_uuid: SAMPLE_COLOR_UUID },
          garment_color_names: ["Ivory", "Black"],
          color_note: null,
        };
      case "mockup.generate":
        return { handle: "mock-1", status: "pending", mockup_ids: ["m1", "m2", "m3", "m4", "m5"] };
      case "mockup.get_generation":
        return { status: "complete", done: true, mockups: sampleMockups() };
      default:
        throw new Error(`Unexpected tool ${name}`);
    }
  });

  const opts = parseArgs([
    "small fox badge",
    "--product",
    SAMPLE_PRODUCT_UUID,
    "--color",
    "ivory",
    "--trend-match",
    SAMPLE_TREND_MATCH_UUID,
  ]);
  const summary = await launchProduct(opts, { retryBackoffMs: 0 });

  assert.equal(calls.filter((c) => c.name === "catalog.get_blank").length, 1);
  const creditCall = calls.find((c) => c.name === "credits.check");
  assert.equal(creditCall.args.required, 21);
  const designCall = calls.find((c) => c.name === "design.generate");
  assert.equal(designCall.args.variant_group_uuid, SAMPLE_COLOR_UUID);
  assert.equal(designCall.args.trend_match_uuid, SAMPLE_TREND_MATCH_UUID);

  const md = renderMarkdown(summary);
  assert.match(md, /- Garment color: Ivory/);
  assert.match(md, /dashboard\/launch-product\/44444444/);
});

test("launchProduct gives a clean error (not TypeError) when server omits colors on --color", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  let designCalled = false;
  setMCPToolCaller(async (name) => {
    if (name === "brand_dna.get") return baseBrand();
    if (name === "catalog.get_blank") return { product: baseBlank({ colors: undefined }) };
    if (name === "credits.list_costs") return { costs: [] };
    if (name === "design.generate") designCalled = true;
    throw new Error(`Unexpected ${name}`);
  });

  const opts = parseArgs(["small fox", "--product", SAMPLE_PRODUCT_UUID, "--color", "Ivory"]);
  await assert.rejects(
    () => launchProduct(opts, { retryBackoffMs: 0 }),
    /did not return garment colors/,
  );
  assert.equal(designCalled, false);
});

test("launchProduct stops immediately without retrying when screening rejects a prompt", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  let generateCount = 0;
  setMCPToolCaller(async (name, args) => {
    if (name === "brand_dna.get") return baseBrand();
    if (name === "catalog.get_blank") return { product: baseBlank() };
    if (name === "credits.list_costs") return { costs: [] };
    if (name === "credits.check") return { balance: 100, required: args.required, sufficient: true };
    if (name === "design.generate") {
      generateCount += 1;
      return { handle: `task-${generateCount}`, status: "pending" };
    }
    if (name === "design.get_generation") {
      return {
        status: "failed",
        done: true,
        design_id: null,
        progress: null,
        stage: "blocked",
        image_url: null,
        error: "Brand names cannot be used.",
        screening: {
          decision: "block",
          category: "trademark",
          message: "Brand names cannot be used.",
          question: null,
          alternatives: [{ label: "Retro runner", prompt: "vintage athletic stripe crest" }],
        },
      };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const opts = parseArgs(["Nike tee", "--product", SAMPLE_PRODUCT_UUID]);
  await assert.rejects(
    () => launchProduct(opts, { retryBackoffMs: 0 }),
    /no credits charged.*Brand names cannot be used.*Retro runner: vintage athletic stripe crest/s,
  );
  assert.equal(generateCount, 1);
});

test("launchProduct does not start a second paid design when polling times out while running", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  let generateCount = 0;
  setMCPToolCaller(async (name, args) => {
    if (name === "brand_dna.get") return baseBrand();
    if (name === "catalog.get_blank") return { product: baseBlank() };
    if (name === "credits.list_costs") return { costs: [] };
    if (name === "credits.check") return { balance: 100, required: args.required, sufficient: true };
    if (name === "design.generate") {
      generateCount += 1;
      return { handle: "task-still-running", status: "pending" };
    }
    if (name === "design.get_generation") {
      return {
        status: "running",
        done: false,
        design_id: null,
        progress: 0.4,
        stage: "rendering",
        image_url: null,
        error: "",
      };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const opts = parseArgs(["slow art", "--product", SAMPLE_PRODUCT_UUID, "--design-timeout", "1"]);
  await assert.rejects(
    () => launchProduct(opts, { retryBackoffMs: 0 }),
    /timed out.*task-still-running/,
  );
  assert.equal(generateCount, 1);
});

test("renderMarkdown notes color mismatches and color_note, and omits unknown color when unrequested", () => {
  const baseSummary = {
    product: baseBlank(),
    design: {
      id: SAMPLE_DESIGN_UUID,
      image_url: "https://cdn.example/d.png",
      garment_color: { name: "Black", hex: "#111111", variant_group_uuid: SAMPLE_COLOR_UUID },
      requested_color: "Ivory",
      color_note: "Dark artwork may blend into Black fabric.",
    },
    mockup_plan: {
      ...buildMockupPlan(baseBlank(), baseBrand()),
      listing_minimum: 5,
      completed_count: 5,
      listing_ready: true,
    },
    product_video_plan: {
      listing_channels: [],
      video_channels: [],
      skipped_channels: [],
      expected_count: 0,
      completed_count: 0,
      skipped_reason: "no listing channels requested",
    },
    mockups: sampleMockups(),
    product_videos: [],
    dashboard_url: `https://vaybel.com/dashboard/launch-product/${SAMPLE_DESIGN_UUID}`,
  };

  const withMismatch = renderMarkdown(baseSummary);
  assert.match(withMismatch, /- Garment color: Black \(requested Ivory\)/);
  assert.match(withMismatch, /- Color note: Dark artwork may blend into Black fabric\./);

  const withoutColor = renderMarkdown({
    ...baseSummary,
    design: { id: SAMPLE_DESIGN_UUID, image_url: null, garment_color: null },
  });
  assert.doesNotMatch(withoutColor, /Garment color:/);
});
