# Find Trend Options

- `--lifecycle emerging|rising|peak|declining`: filter the named-trend feed.
- `--type <trend_type>`: filter by trend type (e.g. `aesthetic`).
- positional product type or `--product-type`: optional ProductType search term
  such as `tshirt` or `hoodie` — filters `trend.list` to trends supporting that
  product type and picks the matching keyword child for concept generation.
- `--trend <uuid>`: skip ranking and load a specific named trend.
- `--match <uuid>`: keyword-direct mode — concept against a specific keyword
  row (from a previous run's `keywords[]`).
- `--trend` and `--match` accept a unique prefix of at least 8 hex characters of
  the UUID instead of the full id.
- `--no-concept`: read-only browse mode. No concept generation.
- `--seasonal-events`: include current seasonal-calendar context.
- `--limit N`: page size for trend ranking. Default: 10.

The runner returns product UUIDs from the concept when available. Those UUIDs
can be passed to launch-product with `--product`.
