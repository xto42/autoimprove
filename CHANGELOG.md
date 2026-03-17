# Changelog

## 0.1.0

Initial release.

- Core iteration loop: optimize → generate → evaluate → commit/revert
- Smart model routing: Haiku eval, Sonnet optimize, Opus on plateau escalation
- Visual and text evaluation modes via Anthropic SDK tool_use
- Git-based hill-climbing with automatic commit/revert
- Assertion packs: web-quality, document-quality, api-response, code-quality
- Scroll-based terminal UI with progress indicators
- NDJSON structured logging
- Resume support for interrupted runs
- Path validation security (reject mutable files outside project root)
- Setup script and SKILL.md generation
