import { readFileSync, existsSync } from "fs";
import { join, resolve } from "path";
import { $ } from "bun";
import type {
  TaskConfig,
  IOptimizer,
  IEvaluator,
  ILogger,
  ITerminalUI,
  RunState,
  IterationResult,
  AssertionResult,
  IterationSummary,
} from "./types.js";
import { calculateScore, detectPlateau } from "./scorer.js";
import { commitFiles, revertFiles, isClean } from "./git-ops.js";
import { generateSummaries } from "./summary.js";
import { getAnthropicApiKey } from "./env.js";

export interface OrchestratorConfig {
  optimizer: IOptimizer;
  evaluator: IEvaluator;
  logger: ILogger;
  ui: ITerminalUI;
  config: TaskConfig;
  projectRoot: string;
  version: string;
}

export class Orchestrator {
  private optimizer: IOptimizer;
  private evaluator: IEvaluator;
  private logger: ILogger;
  private ui: ITerminalUI;
  private config: TaskConfig;
  private projectRoot: string;
  private version: string;
  private state: RunState;
  private stopped = false;

  constructor(opts: OrchestratorConfig) {
    this.optimizer = opts.optimizer;
    this.evaluator = opts.evaluator;
    this.logger = opts.logger;
    this.ui = opts.ui;
    this.config = opts.config;
    this.projectRoot = opts.projectRoot;
    this.version = opts.version;

    this.state = {
      version: this.version,
      taskName: this.config.name,
      startedAt: new Date().toISOString(),
      iterations: [],
      bestScore: 0,
      bestIteration: 0,
      status: "running",
    };
  }

  async preflight(): Promise<void> {
    // Check API key
    const apiKey = getAnthropicApiKey();
    if (!apiKey) {
      throw new Error(
        "ANTHROPIC_API_KEY not set. Add it to .env.local or set it in your environment."
      );
    }

    // Check claude CLI
    try {
      await $`claude --version`.quiet();
    } catch {
      throw new Error("claude CLI not found. Install it from https://claude.ai/download");
    }

    // Check git clean
    const clean = await isClean(this.projectRoot);
    if (!clean) {
      throw new Error(
        "Working directory has uncommitted changes. Commit or stash them first."
      );
    }

    // Verify mutable files exist
    for (const file of this.config.mutableFiles) {
      const fullPath = resolve(this.projectRoot, file);
      if (!existsSync(fullPath)) {
        throw new Error(`Mutable file not found: ${file}`);
      }
    }
  }

  async resume(existingState: RunState): Promise<void> {
    if (existingState.version !== this.version) {
      throw new Error(
        `Version mismatch: results.json is v${existingState.version}, engine is v${this.version}. Cannot resume.`
      );
    }

    this.state = {
      ...existingState,
      status: "running",
      stopReason: undefined,
    };
  }

  async run(): Promise<RunState> {
    this.ui.printStartup(this.config, this.version);

    const startIteration = this.state.iterations.length + 1;

    for (
      let i = startIteration;
      i <= this.config.maxIterations && !this.stopped;
      i++
    ) {
      const result = await this.runIteration(i);
      if (!result) break;

      this.state.iterations.push(result);

      if (result.improved) {
        this.state.bestScore = result.score;
        this.state.bestIteration = result.iteration;
      }

      this.logger.logIteration(result);
      this.logger.writeState(this.state);
      this.ui.printIteration(result, this.state.bestScore);

      // Sanity check: first iteration scores 1.0
      if (i === 1 && result.score === 1.0) {
        this.ui.printWarning(
          "First evaluation scored 100%. Your assertions may be too lenient."
        );
      }

      // Check stop conditions
      if (result.score >= this.config.targetScore) {
        this.state.status = "completed";
        this.state.stopReason = "Target score reached";
        break;
      }

      const scores = this.state.iterations.map((it) => it.score);
      const totalPlateau = this.countPlateauIterations(scores);

      if (totalPlateau >= this.config.plateauThreshold * 2) {
        this.state.status = "stopped";
        this.state.stopReason = "Extended plateau — no further improvement";
        break;
      }
    }

    if (
      this.state.status === "running" &&
      this.state.iterations.length >= this.config.maxIterations
    ) {
      this.state.status = "stopped";
      this.state.stopReason = "Max iterations reached";
    }

    if (this.stopped) {
      this.state.status = "stopped";
      this.state.stopReason = "Interrupted by user";
    }

    this.logger.writeState(this.state);

    // Print summary
    let summaries: IterationSummary[] = [];
    try {
      summaries = await generateSummaries(this.projectRoot);
    } catch {
      // Summary generation is best-effort
    }
    this.ui.printSummary(this.state, summaries);

    return this.state;
  }

  stop(): void {
    this.stopped = true;
    this.ui.stopSpinner();
  }

  private async runIteration(
    iteration: number
  ): Promise<IterationResult | null> {
    const model = this.selectModel(iteration);

    // Read current file contents
    const mutableFiles = this.config.mutableFiles.map((path) => ({
      path,
      content: readFileSync(resolve(this.projectRoot, path), "utf-8"),
    }));

    const readOnlyContext = this.config.readOnlyContext?.map((path) => ({
      path,
      content: readFileSync(resolve(this.projectRoot, path), "utf-8"),
    }));

    // Get previous failed assertions
    const lastResult = this.state.iterations[this.state.iterations.length - 1];
    const failedAssertions = lastResult
      ? lastResult.results.filter((r) => !r.pass)
      : [];

    // Optimize
    this.ui.startSpinner(`Iteration #${iteration} — optimizing (${model})`);
    try {
      await this.optimizer.optimize({
        strategy: this.config.strategy,
        mutableFiles,
        readOnlyContext,
        failedAssertions,
        allAssertions: this.config.assertions,
        currentScore: this.state.bestScore,
        iteration,
        model,
      });
    } catch (error) {
      this.ui.stopSpinner();
      this.ui.printWarning(
        `Optimizer failed: ${(error as Error).message}`
      );
      await revertFiles(this.projectRoot, this.config.mutableFiles);
      return null;
    }

    // Generate output
    this.ui.startSpinner(`Iteration #${iteration} — generating output`);
    try {
      await $`sh -c ${this.config.generate.command}`.cwd(this.projectRoot).quiet();
    } catch (error) {
      this.ui.stopSpinner();
      this.ui.printWarning(
        `Generate command failed: ${(error as Error).message}`
      );
      await revertFiles(this.projectRoot, this.config.mutableFiles);
      return null;
    }

    // Screenshot (visual mode only)
    if (
      this.config.evalMode === "visual" &&
      this.config.screenshot
    ) {
      this.ui.startSpinner(`Iteration #${iteration} — taking screenshot`);
      try {
        await $`sh -c ${this.config.screenshot.command}`
          .cwd(this.projectRoot)
          .quiet();
      } catch (error) {
        this.ui.stopSpinner();
        this.ui.printWarning(
          `Screenshot command failed: ${(error as Error).message}`
        );
        await revertFiles(this.projectRoot, this.config.mutableFiles);
        return null;
      }
    }

    // Evaluate
    this.ui.startSpinner(`Iteration #${iteration} — evaluating`);
    let results: AssertionResult[];
    try {
      if (this.config.evalMode === "visual" && this.config.screenshot) {
        results = await this.evaluator.evaluate({
          mode: "visual",
          assertions: this.config.assertions,
          imagePath: resolve(
            this.projectRoot,
            this.config.screenshot.outputPattern
          ),
        });
      } else {
        const textContent = readFileSync(
          resolve(this.projectRoot, this.config.generate.outputFile),
          "utf-8"
        );
        results = await this.evaluator.evaluate({
          mode: "text",
          assertions: this.config.assertions,
          textContent,
        });
      }
    } catch (error) {
      this.ui.stopSpinner();
      this.ui.printWarning(
        `Evaluator failed: ${(error as Error).message}`
      );
      await revertFiles(this.projectRoot, this.config.mutableFiles);
      return null;
    }

    this.ui.stopSpinner();

    // Score
    const { score, passing, total } = calculateScore(results);
    const improved = score > this.state.bestScore;

    // Commit or revert
    if (improved) {
      await commitFiles(
        this.projectRoot,
        this.config.mutableFiles,
        `autoimprove: iteration ${iteration} — score ${(score * 100).toFixed(0)}%`
      );
    } else {
      await revertFiles(this.projectRoot, this.config.mutableFiles);
    }

    return {
      iteration,
      score,
      passing,
      total,
      results,
      improved,
      model,
      timestamp: new Date().toISOString(),
    };
  }

  private selectModel(iteration: number): string {
    const scores = this.state.iterations.map((it) => it.score);
    const isOnPlateau = detectPlateau(
      scores,
      this.config.plateauThreshold
    );

    if (isOnPlateau) {
      return "opus";
    }

    return "sonnet";
  }

  private countPlateauIterations(scores: number[]): number {
    if (scores.length < 2) return 0;
    let count = 0;
    const bestSoFar = Math.max(...scores);
    for (let i = scores.length - 1; i >= 0; i--) {
      if (scores[i] < bestSoFar) break;
      count++;
    }
    return count - 1; // Don't count the iteration that achieved the best
  }
}
