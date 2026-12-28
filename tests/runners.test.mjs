import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { setMCPToolCaller } from "../dist/client.js";
import {
  findTrend,
  parseArgs as parseFindTrendArgs,
  renderMarkdown as renderTrendMarkdown,
} from "../dist/skills/find-trend/run.js";
import {
  analyzeInsights,
  parseArgs as parseInsightsArgs,
  percentMetric,
  renderMarkdown as renderInsightsMarkdown,
} from "../dist/skills/analyze-insights/run.js";
import {
  parseArgs as parseOptimizeArgs,
  runOptimize,
} from "../dist/skills/optimize-product/run.js";
import {
  makeContent,
  parseArgs as parseMakeContentArgs,
  renderMarkdown as renderMakeContentMarkdown,
} from "../dist/skills/make-content/run.js";
import {
  parseArgs as parsePlanDropArgs,
  planDrop,
} from "../dist/skills/plan-drop/run.js";
import { parseResearchArgs, runBlankResearch } from "../dist/skills/launch-product/research.js";

const savedPat = process.env.VAYBEL_PAT;

afterEach(() => {
  setMCPToolCaller(null);
  if (savedPat === undefined) {
    delete process.env.VAYBEL_PAT;
  } else {
    process.env.VAYBEL_PAT = savedPat;
  }
});

test("find-trend forwards product_type to trend.list, omits Score: n/a, and uses /dashboard/launch-product/", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  let listArgs = null;
  setMCPToolCaller(async (name, args) => {
    if (name === "trend.list") {
      listArgs = args;
      return {
        results: [{ id: "tr-1", name: "Alpine Utility", one_line: "Mountain graphics" }],
        total: 1,
        page: 1,
        page_size: 10,
        view_counts: {},
      };
    }
    if (name === "trend.get") {
      return {
        id: "tr-1",
        name: "Alpine Utility",
        one_line: "Mountain graphics",
        why_now: "Winter gear demand",
        design_direction: "Clean contour lines",
        lifecycle_stage: "rising",
        trend_type: "aesthetic",
        total_search_volume: 14000,
        peak_search_volume: 18000,
        cluster_size: 4,
        breakout_count: 2,
        suggested_product_types: ["hoodie"],
        seed_group: "brand",
        keywords: [{ id: "kw-1", keyword: "alpine hoodie", product_type: "hoodie", search_volume: 5000, competition: 0.3, opportunity: 85 }],
        has_ideas: true,
        design_ideas: [
          {
            products: [
              {
                product_uuid: "11111111-1111-4111-8111-111111111111",
                title: "Heavy Hoodie",
                technique: "dtg",
                prompt: { concept: "Topo line crest" },
                colors: ["Ivory"],
                design_id: "des-123",
              },
            ],
          },
        ],
      };
    }
    if (name === "trend.get_keyword") {
      return {
        id: "kw-1",
        trend_name: "Alpine Hoodie",
        seed_group: "brand",
        product_type: "hoodie",
        opportunity: 85,
        demand: 80,
        competition: 30,
        design_ideas: [
          {
            products: [
              {
                product_uuid: "11111111-1111-4111-8111-111111111111",
                title: "Heavy Hoodie",
                technique: "dtg",
                prompt: { concept: "Topo line crest" },
                colors: ["Ivory"],
                design_id: "des-123",
              },
            ],
          },
        ],
      };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const summary = await findTrend(parseFindTrendArgs(["hoodie", "--lifecycle", "rising"]));
  assert.equal(listArgs.product_type, "hoodie");
  assert.equal(listArgs.lifecycle, "rising");

  const md = renderTrendMarkdown(summary);
  assert.doesNotMatch(md, /Score:/);
  assert.match(md, /Breakouts: 2/);
  assert.match(md, /https:\/\/vaybel\.com\/dashboard\/launch-product\/des-123/);
  assert.doesNotMatch(md, /\/dashboard\/launch\/des-123/);
});

test("analyze-insights percentMetric never inflates sub-1% CVR by 100x and surfaces coverage", async () => {
  assert.equal(percentMetric({ cvr: 0.05 }, "cvr"), "0.05%");
  assert.equal(percentMetric({ cvr: 0.85 }, "cvr"), "0.85%");
  assert.equal(percentMetric({ cvr: 1 }, "cvr"), "1.00%");
  assert.equal(percentMetric({ cvr: 2.45 }, "cvr"), "2.45%");
  assert.equal(percentMetric({ cvr: null }, "cvr"), "n/a");

  process.env.VAYBEL_PAT = "test-pat";
  setMCPToolCaller(async (name) => {
    if (name === "insight.get_overview") {
      return {
        has_data: true,
        metric_coverage: "partial",
        kpis: { orders: 5, gmv: 199.5, views: 600, cvr: 0.83 },
        deltas: { cvr: 12.5 },
        per_channel: [
          { key: "etsy", channel: "Etsy", orders: 5, gmv: 199.5, views: 600, metric_coverage: "partial" },
        ],
        insights: [],
      };
    }
    if (name === "insight.get_guidance") {
      return { next_action: null, stage: {}, revenue: {}, streak: {} };
    }
    if (name === "insight.list_design_performance") {
      return {
        results: [
          {
            product_design_id: "d-1",
            title: "Alpine Tee",
            orders: 5,
            gmv: 199.5,
            views: 600,
            metric_coverage: "partial",
          },
        ],
        caveat: "Partial coverage sums measured days only.",
        total: 1,
        page: 1,
        page_size: 10,
      };
    }
    if (name === "credits.check") {
      return { balance: 42, required: 0, sufficient: true };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const summary = await analyzeInsights(parseInsightsArgs(["--range", "7d"]));
  const md = renderInsightsMarkdown(summary);
  assert.match(md, /- CVR: 0\.83%/);
  assert.match(md, /Etsy: 5 orders, \$199\.50 GMV, 600 views \[partial coverage - floor\]/);
  assert.match(md, /Alpine Tee: 5 orders, \$199\.50 GMV, 600 views \[partial coverage - floor\]/);
});

test("optimize-product builds /dashboard/optimize-product/ URLs across all modes", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  setMCPToolCaller(async (name) => {
    if (name === "optimize.refresh_listing") {
      return { found: true, listing_uuid: "l-1", channel: "etsy", message: "Found Etsy listing" };
    }
    if (name === "optimize.check_duplicate") {
      return { is_imported: true, existing_design_uuid: "des-dup" };
    }
    if (name === "optimize.import_product") {
      return { handle: "opt-1", status: "pending", category: "import", task_type: "import_optimize_product" };
    }
    if (name === "optimize.get_generation") {
      return {
        status: "complete",
        done: true,
        progress: 1,
        message: "Imported",
        product_design_uuid: "des-new",
        listing_uuid: "l-2",
        error: "",
      };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const refreshed = await runOptimize(parseOptimizeArgs(["--design-id", "des-ref", "--refresh-listing"]));
  assert.equal(refreshed.dashboard_url, "https://vaybel.com/dashboard/optimize-product/des-ref");

  const dup = await runOptimize(parseOptimizeArgs(["--provider", "printify", "--product-id", "ext-1"]));
  assert.equal(dup.dashboard_url, "https://vaybel.com/dashboard/optimize-product/des-dup");

  const imported = await runOptimize(
    parseOptimizeArgs(["--provider", "printify", "--product-id", "ext-1", "--force"]),
  );
  assert.equal(imported.dashboard_url, "https://vaybel.com/dashboard/optimize-product/des-new");
});

test("make-content builds /dashboard/make-content/ URLs, renders action_required/post_id, and forwards confirmations", async () => {
  process.env.VAYBEL_PAT = "test-pat";
  let publishArgs = null;
  let generateArgs = null;
  setMCPToolCaller(async (name, args) => {
    if (name === "content.generate") {
      generateArgs = args;
      return { handle: "c-1", content_id: "c-1", status: "pending", listing_id: "list-9", format: "video" };
    }
    if (name === "content.get") {
      return {
        status: "complete",
        done: true,
        content_id: "c-1",
        phase: "complete",
        progress: 1,
        format: "video",
        requires_video_assembly: true,
        resolved_sales_channel: "tiktok_shop",
        video_url: "https://cdn.example/v.mp4",
        image_urls: [],
        publishable_image_refs: [],
        duration_seconds: 12,
        scenes_count: 3,
        error: "",
      };
    }
    if (name === "social_post.generate") {
      return {
        content_id: "c-1",
        posts: [
          {
            id: "post-7",
            channel: "tiktok",
            text: "Fresh drop",
            hashtags: ["streetwear"],
            link_url: null,
            status: "pending",
            post_url: null,
            external_id: null,
            error: null,
            created_at: "2026-12-27T00:00:00Z",
            updated_at: "2026-12-27T00:00:00Z",
            published_at: null,
          },
        ],
      };
    }
    if (name === "social_post.publish") {
      publishArgs = args;
      return {
        content_id: "c-1",
        results: [
          {
            channel: "tiktok",
            post_id: "post-7",
            status: "publishing",
            publish_url: null,
            external_id: null,
            action_required: "Open TikTok inbox to finish posting.",
            error: null,
          },
        ],
      };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const summary = await makeContent(
    parseMakeContentArgs([
      "list-9",
      "--channels",
      "tiktok",
      "--publish",
      "--confirm-unpublished",
      "tiktok",
    ]),
  );
  assert.equal(summary.dashboard_url, "https://vaybel.com/dashboard/make-content/list-9");
  assert.equal(generateArgs.scene_type, "studio");
  assert.deepEqual(publishArgs.confirm_unpublished, ["tiktok"]);

  const md = renderMakeContentMarkdown(summary);
  assert.match(md, /\[post post-7\]/);
  assert.match(md, /Action required: Open TikTok inbox to finish posting\./);

  await assert.rejects(
    () =>
      makeContent(
        parseMakeContentArgs(["list-9", "--channels", "tiktok", "--confirm-published", "tiktok"]),
      ),
    /require --publish/,
  );
  await assert.rejects(
    () =>
      makeContent(
        parseMakeContentArgs([
          "list-9",
          "--channels",
          "tiktok",
          "--publish",
          "--confirm-published",
          "tiktok",
          "--confirm-unpublished",
          "tiktok",
        ]),
      ),
    /Cannot pass tiktok in both/,
  );
});

test("plan-drop rejects --trend + --match together and runs create + related_trends", async () => {
  assert.throws(
    () => parsePlanDropArgs(["Fall", "--trend", "t-1", "--match", "m-1"]),
    /not both/,
  );

  process.env.VAYBEL_PAT = "test-pat";
  setMCPToolCaller(async (name) => {
    if (name === "drop.create") {
      return {
        id: "drop-1",
        name: "Fall '26",
        kind: "seasonal",
        status: "planning",
        brief: { motifs: ["pumpkin"] },
        target_date: "2026-10-01",
        launched_at: null,
        wrapped_at: null,
        product_count: 0,
        readiness_percent: 66,
        is_ready: false,
        trends: [],
        trend_matches: [],
        listings: [],
        shorts: [],
        posts: [],
        readiness: {
          percent: 66,
          is_ready: false,
          required_total: 3,
          required_done: 2,
          checks: { brief: true, target_date: true, products: false },
          counts: { products: 0, designs_ready: 0, mockups_ready: 0, listings_live: 0, content_ready: 0 },
          channel_groups: [],
          products_detail: [],
        },
      };
    }
    if (name === "drop.related_trends") {
      return { drop: { id: "drop-1", name: "Fall '26" }, results: [] };
    }
    throw new Error(`Unexpected ${name}`);
  });

  const summary = await planDrop(
    parsePlanDropArgs(["Fall '26", "--kind", "seasonal", "--date", "2026-10-01", "--motifs", "pumpkin"]),
  );
  assert.equal(summary.created, true);
  assert.equal(summary.dashboard_url, "https://vaybel.com/dashboard/drops/drop-1");
});

test("blank-research validates flags/UUIDs and checks auth before MCP calls", async () => {
  assert.throws(() => parseResearchArgs(["--help"]), /discover blanks/);
  assert.throws(() => parseResearchArgs(["--products", "not-a-uuid"]), /distinct full product UUIDs/);
  assert.throws(
    () =>
      parseResearchArgs([
        "--products",
        "11111111-1111-4111-8111-111111111111,11111111-1111-4111-8111-111111111111",
      ]),
    /distinct full product UUIDs/,
  );

  delete process.env.VAYBEL_PAT;
  delete process.env.VAYBEL_MCP_TOKEN;
  delete process.env.CLAUDE_PLUGIN_OPTION_vaybel_pat;
  await assert.rejects(() => runBlankResearch(parseResearchArgs(["--category", "tee"])), /Set VAYBEL_PAT/);
});
