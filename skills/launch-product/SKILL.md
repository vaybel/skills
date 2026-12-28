---
name: vaybel:launch-product
version: 0.4.1
description: |
  Launch a Vaybel product through the public MCP server. Use when the user wants
  to create a new apparel product, turn a prompt into a design, generate
  listing-ready mockups, explore a tee or hoodie idea, or test an AOP concept. NOT for trend
  discovery, listing optimization, video generation, social publishing, or any
  workflow requiring private REST APIs.
argument-hint: "<prompt-or-theme> [--product UUID-or-SKU] [--color NAME] [--trend-match UUID] [--category tee|hoodie|...] [--technique dtg|aop|embroidery] [--quality pro|standard] [--listing-channels tiktok_shop,etsy]"
allowed-tools: Bash(npm *), Bash(node *), Read
metadata:
  tags: [vaybel, product, design, mockup]
required_environment_variables:
  - name: VAYBEL_PAT
    prompt: "Vaybel PAT (Dashboard -> Settings -> API & MCP)"
    required_for: "Vaybel MCP access"
---

# Vaybel Launch Product

Run this skill when the user wants to launch a Vaybel product idea. The
scope is the product creation slice of the Vaybel app workflow:

```text
Product -> Design -> Mockups
```

Content and provider-product import are handled by separate workflow skills.
Return dashboard links so the user can continue manually.

## Connected ChatGPT workflow

When this skill is packaged for ChatGPT, use the connected-MCP workflow in
[ChatGPT workflow](references/chatgpt.md). The runner instructions below apply
to the existing local code-on-MCP installation.

## Choose the blank first

Read [Catalog selection](references/catalog-selection.md). Use the bundled
`blank-research` runner to discover and compare cited suitability, tradeoffs,
materials and sizes before generation. Pass the selected full product UUID or
exact SKU with `--product`. If multiple blanks match, the launch runner stops
before spending generation credits.

## Execution

Use the bundled TypeScript runner. The `launch-product` npm script lives in
the **plugin root** — the parent of `skills/launch-product/`, i.e. two
directories above this SKILL.md.

Resolve `$PLUGIN_ROOT` as the **absolute** path of the plugin root:

- If `$CLAUDE_PLUGIN_ROOT` is set in the shell env, use that.
- Otherwise, derive it from this SKILL.md's base directory (shown in the
  skill prompt header). Strip the trailing `skills/launch-product` to get the
  plugin root.

Then invoke:

```bash
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>"
```

Pass through user-provided options:

```bash
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>" --category tee --technique dtg
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>" --product <uuid-or-sku>
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>" --product <uuid-or-sku> --color "<color name>"
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>" --product <uuid-or-sku> --trend-match <keyword-uuid>
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>" --quality standard --json
npm --prefix "$PLUGIN_ROOT" run launch-product -- "<prompt-or-theme>" --listing-channels tiktok_shop,etsy
```

Substitute the resolved absolute path for `$PLUGIN_ROOT` in the actual bash
call — do not rely on the shell expanding an unset variable.

Pass `--color` whenever the user names a garment color, using the name as
`blank-research -- --products <uuid>` returns it in `colors`. If the blank does
not come in that color, the runner stops before spending credits and lists the
colors it has: tell the user and let them choose. Without `--color`, Vaybel
picks a color that suits the design and the summary names it.

The `--quality` option only accepts `pro` or `standard` and controls product
flats. Translate the user's wording before invoking: "premium / high / best /
hi-res" → `pro`; "draft / fast / cheap / low" → `standard`. Default is `pro`
when unspecified.

Use `--listing-channels` only when the user knows where this product will be
listed. It accepts `tiktok_shop`, `etsy`, and `shopify` as a comma-separated
list. When supplied, the runner calls `integration.list` before any generation
and fails fast if a requested channel is not connected, naming the missing
channels and pointing to `Dashboard -> Settings -> Integrations`. If no
fulfillment provider (Printful or Printify) is connected it warns but continues,
since design and mockups do not need one. The runner generates product videos
only for supported video destinations: TikTok Shop and Etsy. Shopify is accepted
as a listing target but skipped for product-video generation because the public
product-video MCP tool does not expose a Shopify-specific video channel.

If dependencies are missing, run `npm --prefix "$PLUGIN_ROOT" install` once.

## Required Environment

- Recommended: `VAYBEL_PAT` is set once in Claude Code settings and reused by
  the Vaybel MCP server and this skill.
- Optional fallback: the Claude plugin `vaybel_pat` option can be set when the
  skill is installed without a shared `VAYBEL_PAT` environment.
- Optional: `VAYBEL_MCP_URL` or plugin option `mcp_url` for local/dev MCP.

Do not ask the user to paste a PAT in chat. Ask them to set the environment
variable or plugin option in their agent environment.

Plan gates:

- Both the base launch flow and listing product videos need the **Starter plan
  or higher**.
- If a gated call fails with `plan_required:`, surface the upgrade path instead
  of retrying.

## Behavior

The runner will:

1. If `--listing-channels` is supplied, call `integration.list` and stop when any
   requested channel is not connected; warn (but continue) when no Printful or
   Printify fulfillment provider is connected.
2. Check credits for the design plus mockup work.
3. Read Brand DNA and fold concise brand context into the prompt.
4. Validate the selected catalog product from `--product`, or accept a unique
   catalog match. Multiple matches require an explicit selection.
   With `--color`, look the color up on that product and stop when it has none
   by that name.
5. Generate the design and wait for completion.
6. Generate listing-ready mockups and wait for completion.
7. If listing channels were supplied, generate only the product videos those
   channels can use.
8. Print a short launch summary with product, design, grouped mockup links, and
   the Vaybel dashboard URL.

Mockup policy:

- Always request product flats (`flat`) and studio virtual try-on (`vto`) so the
  result has at least five listing images: front/back flats plus front/side/back
  VTO.
- Select the first Brand DNA audience whose `gender_options` overlap the
  product. For one-gender products, pass that gender. For unisex products with
  both genders available, let the MCP server choose the first valid created
  virtual model.
- Add detail close-ups (`detail_closeup`) for DTG/non-AOP products. Skip them
  for AOP products because product flats and VTO are more useful listing assets.
- Stop before design generation if Brand DNA has no compatible audience for
  VTO. The five-image listing minimum cannot be met without an audience-backed
  virtual model.

Product-video policy:

- Product videos are listing media, not social `content.*` videos.
- Generate product videos only when `--listing-channels` is supplied. Do not
  default to both channels; that can spend 20 credits per unused video.
- Map `tiktok_shop` to the square TikTok Shop product video and `etsy` to the
  Etsy product video. Skip `shopify` for product-video generation.
- Product videos require completed VTO mockups. Run them after mockups, then
  wait with `product_video.get_generation`.

## Rules

- Call only the bundled launch or read-only blank-research runner. Do not call Vaybel APIs directly.
- Do not shell out to a Vaybel CLI.
- Do not invent product UUIDs or SKUs.
- Stop if auth, catalog lookup, credits, design generation, or mockup generation
  fails.
- Surface only concise summaries and URLs. Do not dump full MCP payloads into
  chat.
- After the runner succeeds, preserve its Markdown links and section structure.
  Do not rewrite CDN URLs into plain filenames or generic labels.

## References

- Product workflow details: `references/workflow.md`
- Catalog selection: `references/catalog-selection.md`
- AOP and DTG guidance: `references/aop-dtg.md`
- Common failures: `references/troubleshooting.md`
