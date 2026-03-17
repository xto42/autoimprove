# Autoimprove

Autonomous code improvement engine. Iteratively optimizes code to pass quality assertions.

## Project structure

- `engine/src/` — TypeScript source (run directly with `bun run`)
- `engine/test/` — Unit tests (`bun test`)
- `assertions/` — Assertion pack JSON files
- `scripts/` — Build/gen scripts

## Commands

- `bun test` — Run all tests
- `bun run gen:skill-docs` — Generate SKILL.md from template
- `bun run engine/src/cli.ts --version` — Print version
- `./setup` — Install dependencies

## Conventions

- Entry point: `engine/src/cli.ts` (shebang, run with bun)
- All engine modules use dependency injection for testability
- NDJSON to stdout, UI to stderr
- Git commits use `autoimprove:` prefix
- Mutable file paths must resolve within project root (path traversal protection)
