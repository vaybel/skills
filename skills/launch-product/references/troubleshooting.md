# Troubleshooting

## Missing PAT

Ask the user to set:

```bash
export VAYBEL_PAT="<your-vaybel-pat>"
```

Do not ask them to paste the token into chat.

## Insufficient Credits

Stop and report the balance and required amount. Do not retry generation.

## No Catalog Match

Ask for a different product UUID, SKU, category, technique, or search term.

## Design Timeout

Return the task status and handle, and tell the user the design may still be
running in Vaybel. Do not start a second design automatically.

## Prompt Stopped by Screening

If `design.get_generation` returns `failed` with a `screening` object, the
request was stopped before generation (for example a brand, celebrity, or
copyrighted character name) and no credits were charged. Show
`screening.message`, ask `screening.question` if present, and offer
`screening.alternatives` as new prompts instead of resending the original.

## Color Not Offered Or Low Contrast

If the chosen blank does not come in the requested `--color`, the runner stops
before spending credits and lists the colors available on that blank. Let the
user pick one of those colors or another blank.

If a free garment color change (`design.edit` with `variant_group_uuid` and no
`instruction`) returns a `color_note`, pass that warning on to the user because
the existing artwork may blend into the new fabric color.

## Mockup Timeout

Return the mockup status. Do not dispatch another mockup batch unless the user
explicitly asks.

## No VTO Audience Or Model

The launch-product runner requests VTO to meet the five-mockup listing minimum.
If Brand DNA has no compatible audience, stop before design generation and ask
the user to add an audience in Vaybel Brand Kit.

If `mockup.generate` reports that no virtual model exists for the chosen
audience, tell the user the audience needs a created virtual model before VTO can
run. Do not fake the listing-ready minimum with only flats or detail close-ups.

## Product Video Failure

Product videos require completed VTO mockups. If `product_video.generate` says
VTO mockups are missing or pending, return that status and do not retry video
generation until mockups are complete.

If a requested listing channel is Shopify only, skip product-video generation.
The public MCP video tool supports TikTok Shop and Etsy product videos.
