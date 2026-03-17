#!/usr/bin/env bun

import { readFileSync, writeFileSync, readdirSync } from "fs";
import { join, resolve, dirname } from "path";

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
const TMPL_PATH = join(ROOT, "SKILL.md.tmpl");
const OUTPUT_PATH = join(ROOT, "SKILL.md");
const ASSERTIONS_DIR = join(ROOT, "assertions");

function generateEngineDiscovery(): string {
  return `The engine is discovered using a two-step fallback:

1. **Project-local**: Check if \`./node_modules/autoimprove/engine/src/cli.ts\` exists
2. **Global skill**: Fall back to \`~/.claude/skills/autoimprove/engine/src/cli.ts\`

The skill resolves the engine path and stores it in \`$_ENGINE\` for launch commands.

\`\`\`bash
# Discovery logic (run by the skill, not the user)
if [ -f "./node_modules/autoimprove/engine/src/cli.ts" ]; then
  _ENGINE="./node_modules/autoimprove/engine/src/cli.ts"
elif [ -f "$HOME/.claude/skills/autoimprove/engine/src/cli.ts" ]; then
  _ENGINE="$HOME/.claude/skills/autoimprove/engine/src/cli.ts"
else
  echo "Error: autoimprove engine not found"
  exit 1
fi
\`\`\``;
}

function generateAssertionPacks(): string {
  const files = readdirSync(ASSERTIONS_DIR).filter((f) => f.endsWith(".json"));
  const lines: string[] = ["**Available assertion packs:**", ""];

  for (const file of files.sort()) {
    const name = file.replace(".json", "");
    const assertions = JSON.parse(
      readFileSync(join(ASSERTIONS_DIR, file), "utf-8")
    );
    const ids = assertions.map((a: { id: string }) => a.id);
    lines.push(`- \`${name}\`: ${ids.join(", ")}`);
  }

  lines.push("");
  lines.push(
    'To use a pack, add it to the task config: `"assertionPacks": ["web-quality"]`'
  );
  lines.push(
    "Pack assertions are merged with inline assertions. Inline assertions take priority on ID conflicts."
  );

  return lines.join("\n");
}

function main(): void {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");

  const template = readFileSync(TMPL_PATH, "utf-8");

  let output = template;
  output = output.replace("{{ENGINE_DISCOVERY}}", generateEngineDiscovery());
  output = output.replace("{{ASSERTION_PACKS}}", generateAssertionPacks());

  if (dryRun) {
    // Check if current SKILL.md matches
    try {
      const current = readFileSync(OUTPUT_PATH, "utf-8");
      if (current === output) {
        console.log("SKILL.md is up to date");
        process.exit(0);
      } else {
        console.log("SKILL.md is out of date — run `bun run gen:skill-docs` to regenerate");
        process.exit(1);
      }
    } catch {
      console.log("SKILL.md does not exist — run `bun run gen:skill-docs` to generate");
      process.exit(1);
    }
  }

  writeFileSync(OUTPUT_PATH, output);
  console.log(`Generated ${OUTPUT_PATH}`);
}

main();
