# Contributing

Vaybel Skills are code-on-MCP workflows. Keep changes small, auditable, and
aligned with the public Vaybel MCP surface.

## Rules

- Skills call MCP from TypeScript code.
- Skills do not shell out to a Vaybel CLI.
- Skills do not call private REST APIs.
- Do not add workflow skills unless the required public MCP tools exist.
- Keep `SKILL.md` under 300 lines.
- Keep root `VERSION`, package version, skill versions, and plugin manifest
  versions in sync.
- Wrapper files in `servers/vaybel/` must remain thin and tool-shaped.

## Checks

```bash
npm run validate
npm run typecheck
npm run build
npm test
npm audit --omit=dev --audit-level=moderate
```

Before publishing or changing install metadata, also run:

```bash
scripts/smoke/host_install_smoke.sh
```

## Adding a Skill

1. Add `skills/<workflow>/SKILL.md`, `skills/<workflow>/run.ts`, agent
   metadata, and references when the workflow needs them.
2. Add or reuse wrappers in `servers/vaybel/`.
3. Confirm `skills/<workflow>/SKILL.md` sets `name: vaybel:<workflow>` (do not
   add a `skills` array to `.claude-plugin/marketplace.json`; Claude discovers
   skills from `./skills/` automatically).
4. Add an eval file under `evals/<workflow>.md`, update `SKILL_ORDER` in
   `docs-site/scripts/sync-docs.mjs`, and update `README.md`, `COOKBOOK.md`,
   and `scripts/smoke/host_install_smoke.sh`.
5. Run validation, typecheck, and tests.
