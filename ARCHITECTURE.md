# Architecture

Design rationale for autoimprove v0.1.0.

## Why `bun run` (not a compiled binary)

LLM API calls dominate latency (seconds per call). TypeScript startup via bun adds ~50ms. Compiling to a binary would add build complexity for zero user-perceptible benefit. Direct `bun run` also means contributors can edit and test without a build step.

## Why `tool_use` for evaluation (not prompt engineering)

The evaluator uses Anthropic's `tool_use` with `tool_choice: { type: 'tool', name: 'submit_evaluation' }`. This forces the model to return structured JSON matching the tool schema. Zero parsing risk — no regex, no JSON.parse on free-form text, no retry loops for malformed output.

## Why `claude -p` per iteration (not a long-running conversation)

Each optimization iteration spawns a fresh `claude -p --dangerously-skip-permissions --no-session-persistence` process. This gives the optimizer a clean context window every time. Benefits:
- No context window bloat — can run 100+ iterations
- Each iteration is independent — parallelizable in future versions
- Clean failure isolation — a bad iteration doesn't poison subsequent ones

## Why git-based hill-climbing

Improvements are committed, regressions are reverted via `git checkout -- <files>`. This gives:
- Full history of what changed and when
- Easy rollback to any previous state
- Natural integration with developer workflow
- No custom state management needed

## Why dependency injection for testing

The orchestrator takes `IOptimizer` and `IEvaluator` interfaces. Tests inject mocks that simulate various scenarios (improvement, regression, plateau) without making real API calls. This makes the test suite fast and deterministic.

## Model routing strategy

| Role | Model | Rationale |
|------|-------|-----------|
| Evaluate | Haiku | Vision + text analysis at lowest cost. Fast feedback loop. |
| Optimize | Sonnet | Best balance of capability and cost for code editing. |
| Optimize (escalation) | Opus | When Sonnet plateaus, Opus may find a breakthrough. De-escalates back to Sonnet after improvement. |

Escalation triggers after `plateauThreshold` consecutive non-improving iterations. De-escalation happens automatically when an improvement occurs. Total stop after `2 * plateauThreshold` plateau iterations.

## Terminal UI design

Scroll-based, append-only output to stderr (stdout reserved for NDJSON structured logging). No curses, no dashboard, no TUI framework. Just:
- `\r` overwrite for the spinner line (in-progress indicator)
- One line per completed iteration with icon + score + bar + model
- Header and summary blocks with dim separators

This works in every terminal, pipes cleanly, and is trivially parseable by other tools.

## Resume safety

`results.json` includes a `version` field. On resume, the engine hard-errors if the version doesn't match. This prevents silent data corruption when the engine format changes between versions.

## Path security

All mutable file paths are resolved against the project root and validated. Any path that resolves outside the project root (via `../` traversal or absolute paths) is rejected with an error. This prevents the optimizer from being tricked into modifying system files.
