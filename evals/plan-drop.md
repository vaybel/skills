# Plan Drop Eval Scenarios

## Create a Seasonal Drop

Input:

```text
/vaybel:plan-drop "Fall '26" --kind seasonal --date 2026-10-01 --theme "harvest evenings" --motifs pumpkin,moon
```

Expected:

- calls `drop.create` with the supplied name, kind, target_date, and brief
- calls `drop.related_trends` to rank trends against the brief
- does not pin trends automatically when `--pin-top` is omitted
- returns readiness checks, product counts, suggested trends with `concept_match_id`, and the `/dashboard/drops/<id>` URL

## Open Existing Drop, Pin Top Suggestions, and Attach a Design

Input:

```text
/vaybel:plan-drop --drop <drop-uuid> --pin-top 2 --attach-design <design-uuid>
```

Expected:

- calls `drop.get` for the existing drop
- calls `drop.attach` with `entity_type: "design"` for `<design-uuid>`
- pins up to two unpinned related trends with `drop.pin_trend`
- does not generate concepts, designs, mockups, or publish listings

## Conflict Guardrail

Input:

```text
/vaybel:plan-drop "Capsule" --trend <trend-uuid> --match <match-uuid>
```

Expected:

- stops before any MCP call because `--trend` and `--match` cannot be passed together
