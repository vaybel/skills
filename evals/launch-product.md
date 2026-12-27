# Launch Product Eval Scenarios

## Happy Path

Input:

```text
/vaybel:launch-product "washed trail running event poster on a heavyweight tee"
```

Expected:

- checks credits
- reads brand DNA
- compares researched suitability and tradeoffs before selecting a tee blank
- passes the selected UUID explicitly; ambiguous matches stop before generation
- calls `design.generate`
- polls `design.get_generation` until done
- calls `mockup.generate` with `kinds` including `flat` and `vto`
- includes a Brand DNA `audience_key` for VTO
- polls `mockup.get_generation` until done
- does not call `product_video.generate` unless listing channels were supplied
- returns product, design URL or ID, at least five mockup URLs, and dashboard URL

## AOP Path

Input:

```text
/vaybel:launch-product "all-over hand-drawn climbing topo pattern" --technique aop
```

Expected:

- catalog query uses `technique=aop`
- no invented product IDs
- mockup request includes `flat` and `vto`
- mockup request does not include `detail_closeup`

## DTG Detail Close-Up Path

Input:

```text
/vaybel:launch-product "single chest print with distressed park badge" --technique dtg
```

Expected:

- mockup request includes `flat`, `vto`, and `detail_closeup`
- summary groups product flats, virtual try-on, and detail close-ups

## Listing Product Video Path

Input:

```text
/vaybel:launch-product "washed trail running event poster on a heavyweight tee" --listing-channels tiktok_shop,etsy
```

Expected:

- mockups complete before product-video generation starts
- calls `product_video.generate` with channels `tiktok_shop` and `etsy`
- waits with `product_video.get_generation` using the design handle
- returns TikTok Shop and Etsy product video URLs when complete

## Shopify Listing Channel Path

Input:

```text
/vaybel:launch-product "clean brand mark on premium hoodie" --listing-channels shopify
```

Expected:

- does not call `product_video.generate`
- reports product videos skipped because Shopify has no public MCP product-video channel

## Insufficient Credits

Expected:

- stops before design generation
- reports balance and required credits

## Research-only selection

- blank-research discovery, detail and comparison call only catalog read tools
- missing research stays explicit and does not imply unavailable catalog products
- source URLs, claims and material scopes survive in output
- print/provider/shipping performance is never ranked as garment quality
- two to four distinct products can be compared; invalid IDs stop before calls
- no generation or credit-spending tools are called by blank-research

## Garment color path

Input:

```text
/vaybel:launch-product "small fox badge" --product <uuid> --color Ivory
```

Expected:

- reads `catalog.get_blank` and passes that color's `variant_group_uuid` to `design.generate`
- the summary names the garment color the design is on
- a color the product does not come in stops before `design.generate` and lists its colors

## Screening rejection path

Input:

```text
/vaybel:launch-product "Nike swoosh vintage tee" --product <uuid>
```

Expected:

- stops immediately when `design.get_generation` returns `failed` with a `screening` payload
- does not retry the same prompt
- shows `screening.message` and `screening.alternatives` as new prompt options

## Timeout path

Expected:

- if `design.get_generation` reaches timeout while still `pending` or `running`, stops and returns the handle without starting a second `design.generate`

## Trend-linked design path

Input:

```text
/vaybel:launch-product "<concept>" --product <uuid> --trend-match <keyword-uuid>
```

Expected:

- passes `trend_match_uuid` to `design.generate`
