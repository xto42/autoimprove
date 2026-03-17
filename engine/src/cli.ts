#!/usr/bin/env bun

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { loadEnv, getAnthropicApiKey } from "./env.js";
import { loadTaskConfig } from "./config.js";
import { Orchestrator } from "./orchestrator.js";
import { Optimizer } from "./optimizer.js";
import { Evaluator } from "./evaluator.js";
import { Logger } from "./logger.js";
import { TerminalUI } from "./terminal-ui.js";

const ENGINE_DIR = dirname(new URL(import.meta.url).pathname);
const ENGINE_ROOT = resolve(ENGINE_DIR, "../..");
const VERSION = readFileSync(resolve(ENGINE_ROOT, "VERSION"), "utf-8").trim();

function printUsage(): void {
  console.error(`
autoimprove v${VERSION}

Usage: bun run engine/src/cli.ts [options]

Options:
  --task <name>       Task name (required)
  --target <0-1>      Target score (default: 0.95)
  --max-iter <n>      Max iterations (default: 100)
  --dry-run           Run 1 iteration then stop
  --resume            Resume from previous run
  --force             Skip preflight checks
  --version           Print version and exit
  -h, --help          Show this help
`);
}

function parseArgs(
  args: string[]
): {
  task?: string;
  target?: number;
  maxIter?: number;
  dryRun: boolean;
  resume: boolean;
  force: boolean;
  version: boolean;
  help: boolean;
} {
  const result = {
    task: undefined as string | undefined,
    target: undefined as number | undefined,
    maxIter: undefined as number | undefined,
    dryRun: false,
    resume: false,
    force: false,
    version: false,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--task":
        result.task = args[++i];
        break;
      case "--target":
        result.target = parseFloat(args[++i]);
        break;
      case "--max-iter":
        result.maxIter = parseInt(args[++i], 10);
        break;
      case "--dry-run":
        result.dryRun = true;
        break;
      case "--resume":
        result.resume = true;
        break;
      case "--force":
        result.force = true;
        break;
      case "--version":
        result.version = true;
        break;
      case "-h":
      case "--help":
        result.help = true;
        break;
      default:
        console.error(`Unknown argument: ${args[i]}`);
        process.exit(1);
    }
  }

  return result;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.version) {
    console.log(`autoimprove v${VERSION}`);
    process.exit(0);
  }

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  if (!args.task) {
    console.error("Error: --task is required");
    printUsage();
    process.exit(1);
  }

  // Determine project root (cwd by default)
  const projectRoot = process.cwd();

  // Load env
  loadEnv(projectRoot);

  // Load task config
  let config;
  try {
    config = loadTaskConfig(projectRoot, args.task, resolve(ENGINE_ROOT, "assertions"));
  } catch (error) {
    console.error(`Error: ${(error as Error).message}`);
    process.exit(1);
  }

  // Apply CLI overrides
  if (args.target !== undefined) config.targetScore = args.target;
  if (args.maxIter !== undefined) config.maxIterations = args.maxIter;
  if (args.dryRun) config.maxIterations = 1;

  // Create dependencies
  const apiKey = getAnthropicApiKey();
  if (!apiKey) {
    console.error(
      "Error: ANTHROPIC_API_KEY not set. Add it to .env.local or set it in your environment."
    );
    process.exit(1);
  }

  const ui = new TerminalUI();
  const logger = new Logger(projectRoot);
  const optimizer = new Optimizer();
  const evaluator = new Evaluator(apiKey);

  const orchestrator = new Orchestrator({
    optimizer,
    evaluator,
    logger,
    ui,
    config,
    projectRoot,
    version: VERSION,
  });

  // SIGINT handler
  process.on("SIGINT", () => {
    orchestrator.stop();
    process.exit(130);
  });

  // Resume
  if (args.resume) {
    const existing = logger.loadState(args.task);
    if (!existing) {
      console.error("Error: No previous run found to resume");
      process.exit(1);
    }
    await orchestrator.resume(existing);
  }

  // Preflight
  if (!args.force) {
    try {
      await orchestrator.preflight();
    } catch (error) {
      console.error(`Preflight failed: ${(error as Error).message}`);
      process.exit(1);
    }
  }

  // Run
  const state = await orchestrator.run();
  process.exit(state.status === "completed" ? 0 : 1);
}

main().catch((error) => {
  console.error(`Fatal error: ${(error as Error).message}`);
  process.exit(1);
});
