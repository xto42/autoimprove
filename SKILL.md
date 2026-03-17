# /autoimprove — Self-Improving Code Generation

An autonomous engine that iteratively improves code or prompts to pass quality assertions.
Inspired by [Karpathy's autoresearch](https://github.com/karpathy/autoresearch): define the objective, measure it, let the machine hill-climb toward perfection.

## Philosophy

Explain this to the user at the start of every setup:

> **How autoimprove works:**
>
> You have code (or a prompt, or a template) that produces output — maybe a document, maybe text, maybe formatted data. Today, you manually check the output, spot problems, fix the code, check again. Repeat.
>
> Autoimprove automates this loop. You define WHAT "good" looks like as a set of binary pass/fail assertions. The engine then loops autonomously: an AI edits the code, produces the output, evaluates every assertion, and either keeps the improvement or reverts. Each iteration gets a fresh AI context, so it can run 100+ times without slowing down.
>
> It works for anything with a measurable output: document generators (PPTX, PDF, HTML), text pipelines (prompts, templates, formatters), code quality (linters, test output), data transforms — anything where you can describe "good" and check the result.

```
  THE AUTOIMPROVE LOOP
  ┌──────────────────────────────────────────────────────┐
  │                                                      │
  │   ┌─ OPTIMIZE ──┐    ┌─ GENERATE ──┐               │
  │   │ claude -p    │───▶│ run command  │               │
  │   │ edits code   │    │ build output │               │
  │   └──────────────┘    └──────┬───────┘               │
  │                              │                       │
  │   ┌─ DECIDE ────┐    ┌─ EVALUATE ──┐               │
  │   │ improved?    │◀───│ assertions   │               │
  │   │ Y: commit    │    │ on output    │               │
  │   │ N: revert    │    │ → score      │               │
  │   └──────┬───────┘    └─────────────┘               │
  │          │                                           │
  │          ▼                                           │
  │   score >= target? → STOP                            │
  │   plateau? → STOP                                    │
  │   else → next iteration                              │
  └──────────────────────────────────────────────────────┘
```

Key principles:
- **Immutable evaluation**: Assertions never change during a run. The optimizer adapts to pass them.
- **Fresh context per iteration**: Each optimizer call uses `claude -p` with a clean context. No context window bloat — can run hundreds of iterations.
- **Hill-climbing**: Only improvements are committed. Regressions are reverted. Best score monotonically increases.
- **Binary assertions**: Each assertion is pass/fail. Score = pass rate. No fuzzy metrics.
- **Two evaluation modes**: `visual` (screenshot → Claude Vision) or `text` (text output → Claude text analysis). Choose based on your output type.
- **Smart model routing**: Haiku for fast evaluation. Sonnet for optimization. Opus escalation when the optimizer plateaus — then back to Sonnet. Maximizes cost-efficiency.

## Engine Discovery

The engine is discovered using a two-step fallback:

1. **Project-local**: Check if `./node_modules/autoimprove/engine/src/cli.ts` exists
2. **Global skill**: Fall back to `~/.claude/skills/autoimprove/engine/src/cli.ts`

The skill resolves the engine path and stores it in `$_ENGINE` for launch commands.

```bash
# Discovery logic (run by the skill, not the user)
if [ -f "./node_modules/autoimprove/engine/src/cli.ts" ]; then
  _ENGINE="./node_modules/autoimprove/engine/src/cli.ts"
elif [ -f "$HOME/.claude/skills/autoimprove/engine/src/cli.ts" ]; then
  _ENGINE="$HOME/.claude/skills/autoimprove/engine/src/cli.ts"
else
  echo "Error: autoimprove engine not found"
  exit 1
fi
```

## Arguments

- `/autoimprove` — Interactive setup: create a new task or select an existing one
- `/autoimprove run <task-name>` — Skip setup, run an existing task
- `/autoimprove status` — Show latest results from the most recent run
- `/autoimprove dry-run <task-name>` — Run 1 mock iteration to verify setup

## UX Principles

**Be the agent, not the instructor.** The skill does the work. The user makes decisions.

- **DO things, don't tell the user to do things.** If a dependency is missing, offer to install it and run the install command yourself. Never say "Please run: brew install X" — instead say "X is missing. Want me to install it?" and then DO it.
- **Check things yourself.** Don't ask "Is LibreOffice installed?" — run the check command yourself and report the result.
- **Keep everything project-local.** API keys go in `.env.local`, npm packages go in the project's `node_modules`. Never suggest modifying shell profiles, global installs, or anything outside the project directory.
- **One question per decision.** Don't batch questions. Each AskUserQuestion is a single decision point with a clear recommendation.
- **Recommend, don't just present options.** Every question has a recommended answer with a one-line reason why.
- **Show progress, not process.** Instead of describing what you're about to do, just do it and show the result.

## Setup Flow

When invoked without `run`, walk the user through setup interactively. Use AskUserQuestion at each step. **Do not skip steps or batch questions.**

### Step 1: Understand the task

Ask: "What are you trying to improve? Describe the code/prompt that produces output, and what's wrong with the output today."

Listen for signals about which evaluation mode to use:
- **Visual outputs** (documents, slides, images, UI screenshots) → `visual` eval mode
- **Text outputs** (generated text, formatted strings, prompt responses, code) → `text` eval mode

Examples to show the user:
- "My PPTX generator has tables that overflow and text that gets clipped" → visual
- "My Claude prompt returns inconsistent JSON format" → text
- "My email template has broken formatting" → text
- "My PDF invoice generator misaligns the totals column" → visual
- "My code formatter sometimes drops indentation" → text

### Step 2: Check for existing setup

Check if `.autoimprove/` exists in the project. If it does, check for existing tasks in `.autoimprove/tasks/`.

If tasks exist, ask:
- Run an existing task
- Create a new task
- View status of the last run

If no `.autoimprove/` directory exists, proceed to Step 3.

### Step 3: Identify mutable files

Ask: "Which file(s) should the optimizer be allowed to edit? These are the ONLY files it will change."

This could be:
- A renderer/generator file (e.g., `pptx.ts`, `pdf-builder.js`)
- A prompt template (e.g., `prompts/summarize.txt`, `system-prompt.ts`)
- A formatter/transformer (e.g., `format-output.ts`)
- A configuration file (e.g., `template.json`)

Read each file to understand what it does. Confirm the list with the user.

### Step 4: Identify reference files (optional)

Ask: "Are there any files the optimizer should READ for context but NOT edit? For example, type definitions, reference implementations, or HTML versions of what the output should look like."

### Step 5: Define assertions

Based on the task description and the mutable files, propose 10-20 binary pass/fail assertions. Tailor assertions to the eval mode.

**Smart assertion proposal:** Check the available assertion packs and propose relevant ones. If assertions from a pack match the task, suggest using the pack instead of writing custom assertions.

**Available assertion packs:**

- `api-response`: valid-json, has-required-fields, correct-types, no-null-required, error-format, pagination, consistent-naming, no-sensitive-data, valid-urls, timestamps-iso
- `code-quality`: no-todos, no-console-log, consistent-naming, type-safety, no-any, error-handling, no-hardcoded-secrets, imports-used, no-dead-code, functions-documented
- `document-quality`: no-text-overflow, tables-complete, alignment, fonts-consistent, margins, headers, page-breaks, images-sized, colors-consistent, readable-size
- `web-quality`: no-console-errors, responsive, images-loaded, text-readable, no-overflow, links-work, heading-hierarchy, alt-text, touch-targets, loading-speed

To use a pack, add it to the task config: `"assertionPacks": ["web-quality"]`
Pack assertions are merged with inline assertions. Inline assertions take priority on ID conflicts.

**For visual tasks**, assertions describe what should be VISIBLE:
```json
{ "id": "header-visible", "description": "A header bar is visible at the top with the title in white text" }
{ "id": "table-complete", "description": "The data table shows at least 5 rows with text in all columns" }
{ "id": "no-text-overflow", "description": "No text is cut off or overflowing its container" }
```

**For text tasks**, assertions describe what the output text should CONTAIN or MATCH:
```json
{ "id": "valid-json", "description": "The output is valid, parseable JSON" }
{ "id": "has-summary", "description": "The output contains a 'summary' field with at least 2 sentences" }
{ "id": "no-placeholder", "description": "The output contains no placeholder text like 'TODO' or 'TBD' or 'PLACEHOLDER'" }
{ "id": "formal-tone", "description": "The text uses formal business English with no contractions or slang" }
```

Present them to the user. Ask them to confirm, add, or remove assertions.

### Step 6: Configure the pipeline

Build the task config by asking about each piece:

**6a. Fixture/input data**: "What data drives the generation? Point me to a fixture file, or I'll help create one."

**6b. Generate command**: "What shell command produces the output from the current code + fixture?"
Examples: `npx tsx .autoimprove/generate.ts`, `node scripts/build-pdf.js`, `python render.py`

**6c. Evaluation mode**: Confirm `visual` or `text` based on Step 1.

**6d. For visual mode only** — Screenshot command: "How do we convert the output to an image for evaluation?"
Examples: `libreoffice --headless --convert-to png`, `wkhtmltoimage`, `puppeteer screenshot script`

**6e. For text mode only** — no screenshot needed. The generate command's output file IS the eval input.

**6f. Strategy**: Write a 2-3 sentence strategy string that gives the optimizer context about what the code does, what constraints exist, and what to focus on.

### Step 7: Dependency check — BE PROACTIVE

This step is about YOU checking and fixing things, not the user. Run all checks silently, then present a summary.

**Run these checks yourself (using Bash):**

```bash
# Always required
bun --version 2>/dev/null
git --version 2>/dev/null
claude --version 2>/dev/null

# Check for ANTHROPIC_API_KEY in project's .env.local (NOT global env)
grep -q ANTHROPIC_API_KEY .env.local 2>/dev/null
```

**Present results as a checklist:**

```
Dependencies check:
  ✓ bun v1.x.x
  ✓ git 2.43.0
  ✓ claude CLI 1.2.3
  ✗ ANTHROPIC_API_KEY — not found in .env.local
```

**Key rules:**
- NEVER suggest adding API keys to `~/.zshrc`, `~/.bashrc`, or any global config. Keys go in `.env.local`.
- NEVER tell the user to run install commands. Offer to run them, then DO it.
- After each install, verify it succeeded by re-running the check.

### Step 8: Write the task config

Write to `.autoimprove/tasks/<name>.json` only — the engine handles everything else.

### Step 9: Launch

Launch the engine:
```bash
bun run $_ENGINE --task <name>
```

Where `$_ENGINE` is resolved via the engine discovery mechanism described above.

## Terminal Output

The engine uses a scroll-based terminal UI (not a dashboard). Output goes to stderr, NDJSON to stdout.

```
autoimprove v0.1.0
────────────────────────────────────
Task:       my-task
Mode:       text
Files:      src/generator.ts
Assertions: 10
Target:     95%
Max iter:   100
Plateau:    5 iterations
────────────────────────────────────

  ✓  #  1   50% █████████░░░░░░░░░░░ 5/10   sonnet
  ✗  #  2   50% █████████░░░░░░░░░░░ 5/10   sonnet
  ✓  #  3   70% █████████████░░░░░░░ 7/10   sonnet
  ✓  #  4   80% ███████████████░░░░░ 8/10   sonnet
  ○  #  5   80% ███████████████░░░░░ 8/10   sonnet
  ✓  #  6   90% █████████████████░░░ 9/10   opus
  ✓  #  7  100% ████████████████████ 10/10  sonnet

────────────────────────────────────
Run complete
Status:     completed (Target score reached)
Best score: 100% (iteration #7)
Iterations: 7

Improvements:
  #1: Added error handling (+12/-3)
  #3: Fixed JSON formatting (+8/-5)
  #4: Added missing fields (+15/-2)
  #6: Restructured output logic (+22/-18)
  #7: Final formatting fixes (+4/-2)
────────────────────────────────────
```

## Run Mode

When invoked with `/autoimprove run <task-name>`:
1. Locate the engine via discovery mechanism
2. Run quick pre-flight checks (non-interactive — just verify and report)
3. Launch: `bun run $_ENGINE --task <name>`

## Status Mode

When invoked with `/autoimprove status`:
1. Read `.autoimprove/runs/results.json`
2. Display: best score, iterations run, cost, latest failures
3. Suggest next actions (resume, adjust assertions, etc.)

## Key Architecture Decisions

- **`claude -p` per iteration**: Fresh context window every time. Can run 100+ iterations without context bloat.
- **Anthropic SDK for evaluation**: Uses `tool_use` with forced tool choice for structured JSON. Zero parsing risk.
- **Single batched eval call**: All assertions in one API call. Much cheaper than one-per-assertion.
- **Git-based hill climbing**: Improvements are committed, regressions are reverted with `git checkout -- <files>`.
- **Smart model routing**: Haiku for evaluation (fast + cheap), Sonnet for optimization (capable), Opus on plateau (breakthrough). Automatic escalation and de-escalation.
- **No compiled binary**: `bun run` directly. LLM calls dominate latency — compile time is irrelevant.
- **Dependency injection**: Orchestrator takes IOptimizer + IEvaluator interfaces for full testability.
- **Path security**: All mutable file paths are resolved and validated against the project root. Path traversal is rejected.
- **Project-local config**: API keys in `.env.local`, dependencies in project `node_modules`. Nothing global.
