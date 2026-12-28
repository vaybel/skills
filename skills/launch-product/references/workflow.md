# Launch Product Workflow

The Vaybel app workflow is:

```text
Product -> Design -> Mockups -> Videos -> Listings
```

This skill covers the product creation segment:

```text
Product -> Design -> Mockups
```

After mockups complete, return the Vaybel dashboard URL for the design so the
user can continue into videos, content, or listings manually.

Expected MCP flow:

1. `credits.check`
2. `brand_dna.get`
3. `catalog.list_blanks`
4. `design.generate`
   - When the user names a garment color, read `catalog.get_blank` first and pass
     that color's `variant_group_uuid`. If the product does not come in it, say so
     before generating.
   - When the user gives a logo, photo or other artwork, pass it as `image` (an
     object with `download_url` and `file_id`) and say in `prompt` how to use it.
     `download_url` is the attached file's link, a public https link the user gave,
     or the file itself as a `data:image/...;base64,` URL; never make up a link.
     Send `image_type: "logo"` for a logo. `design.edit` takes both the same way.
     If the tool lists no `image` input, stop before generating and say the picture
     cannot be used yet.
   - When the design idea comes from a trend or a launch concept
     (`trend.get` / `trend.generate_concept`), ALWAYS pass the keyword's id as
     `trend_match_uuid` (`--trend-match <keyword-uuid>` in the runner): a
     `keywords[].id` from `trend.get`, or an `id` from `trend.list_keywords`.
     Never pass the trend's own top-level id. The keyword links the design to
     real search demand, so listing titles and tags ground in it.
   - Treat a launch concept's `prompt.concept` as the design brief as-is —
     do not expand it with extra motifs or palette lists.
5. Poll `design.get_generation` with `wait_sec` (single poll caps at 50s; re-poll until done)
   - `failed` with a `screening` means the request was stopped before any design
     was made (for example a brand, celebrity, or character name) and nothing
     was charged. Show `screening.message` and offer `screening.alternatives` as
     new prompts; don't resend the same prompt.
   - On completion `garment_color` is the color the design is on and
     `garment_color_names` lists the ones the product comes in. If it is not the
     color the user asked for, tell them.
   - To change only the garment color afterwards, call `design.edit` with
     `variant_group_uuid` and no `instruction`: the artwork is kept, a new design
     is saved and nothing is charged. Pass on `color_note` when there is one.
6. `mockup.generate` with explicit `kinds`
7. Poll `mockup.get_generation` with the returned `handle` (when `handle` is null, every mockup already existed — read them via `mockup.list`)
8. Optional `product_video.generate` for requested listing video channels
9. Optional `product_video.get_generation` with `wait_sec`

The default mockup request is listing-ready:

- `flat` for front/back product flats
- `vto` with `audience_key` for three studio virtual try-on images
- `detail_closeup` only for DTG/non-AOP products

This yields five required listing images for AOP products and eight images for
DTG/non-AOP products.

Product videos are optional and channel-scoped. Only call
`product_video.generate` when the user supplied listing channels. Request
`tiktok_shop` for a square TikTok Shop listing video and `etsy` for an Etsy
listing video. Do not request product videos for Shopify through MCP.

When the user goes on to a listing over MCP, `listing.update` sets a draft's
`price` for every size, or `size_prices` by size, in US dollars, and
`listing.publish` sends those prices. A published listing keeps its prices. Pass
on the `warning` about sizes that sell for less than they cost.

On Shopify, `listing.publish` leaves the product as a draft, not on sale. Tell
the user it is a draft and that setting it to Active in Shopify puts it on sale.
Pass `live: true` only when the user asks for the product to go live now. Other
channels publish live.

Do not use private REST endpoints for listings, optimization, trend feed, or
social publishing. Use the dedicated workflow skills for those tasks.
