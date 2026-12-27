# Cookbook

## Find a Trend Opportunity

```text
/vaybel:find-trend tshirt --lifecycle rising
```

The skill ranks trend matches, generates a launch concept when needed, and
returns product UUIDs that can be fed into launch-product.

## Plan a Drop Around a Trend

```text
/vaybel:plan-drop "Cowgirl capsule" --trend <named-trend-uuid> --date 2026-10-01
/vaybel:plan-drop --drop <drop-uuid> --pin-top 2
```

The first call creates the drop with the trend pinned and the brief seeded from
it. The second ranks the workspace's trends against that brief and pins the two
strongest. Launch from a suggestion with `/vaybel:find-trend --match
<concept-id>` and `/vaybel:launch-product "<concept>" --product <uuid>
--trend-match <concept-id>`, then file the design with
`/vaybel:plan-drop --drop <drop-uuid> --attach-design <design-id>`.

## Launch a Tee From a Prompt

```text
/vaybel:launch-product "distressed motocross type treatment, washed black tee"
```

The skill first discovers and compares suitable blanks using the read-only
blank-research runner. Pass the selected UUID with --product to generate the
design and listing-ready mockups. Multiple catalog matches never silently
select the first result.

## Launch With Listing Product Videos

```text
/vaybel:launch-product "distressed motocross type treatment, washed black tee" --listing-channels tiktok_shop,etsy
```

Listing product videos are generated only for supplied listing channels. TikTok
Shop and Etsy are supported; Shopify is skipped for product-video generation.

## Launch on a Specific Product

```text
/vaybel:launch-product "glacial trail map fragments and tiny elevation labels" --product <product-uuid>
```

Use a catalog product UUID from Vaybel MCP `catalog.list_blanks`.

## Launch on a Specific Garment Color

```text
/vaybel:launch-product "glacial trail map fragments and tiny elevation labels" --product <product-uuid> --color Ivory
```

The skill checks the color on that product first. When the product does not come
in it, the skill lists the colors it has and spends nothing.

## Force AOP

```text
/vaybel:launch-product "all-over checkerboard field with tiny road-race symbols" --technique aop
```

The skill filters the blank catalog to all-over-print candidates before
generating the design.

## Use Standard Mockups

```text
/vaybel:launch-product "small chest logo, vintage surf club" --quality standard
```

The quality flag controls product flats. The skill still requests VTO so the
launch has the five mockups needed for listings. Pro flats remain the default
for presentation-quality output.

## Optimize a Provider Product

```text
/vaybel:optimize-product --provider printify --product-id <external-id>
```

The skill checks for duplicate imports, dispatches the optimize import, waits
for completion, and returns the design/listing IDs.

## Make Social Content

```text
/vaybel:make-content <listing-id> --channels tiktok,instagram
```

The skill generates content, creates social post drafts for the selected
channels, and only publishes when `--publish` is explicitly included.

## Check Insights Before Acting

```text
/vaybel:analyze-insights --range 28d
```

The skill returns KPIs, channel breakdowns, top design snapshots, credit state,
and next-best-action guidance. Use it before choosing which product workflow to
run next.

