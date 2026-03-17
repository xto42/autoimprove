import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { $ } from "bun";
import { Orchestrator } from "../src/orchestrator.js";
import type {
  IOptimizer,
  IEvaluator,
  ILogger,
  ITerminalUI,
  OptimizeContext,
  EvalContext,
  AssertionResult,
  IterationResult,
  RunState,
  TaskConfig,
  IterationSummary,
} from "../src/types.js";

class MockOptimizer implements IOptimizer {
  calls: OptimizeContext[] = [];
  projectRoot?: string;

  async optimize(ctx: OptimizeContext): Promise<void> {
    this.calls.push(ctx);
    // Simulate modifying mutable files so git has something to commit
    if (this.projectRoot) {
      for (const f of ctx.mutableFiles) {
        writeFileSync(
          join(this.projectRoot, f.path),
          f.content + `\n// iteration ${ctx.iteration}`
        );
      }
    }
  }
}

class MockEvaluator implements IEvaluator {
  scores: number[] = [];
  private callIndex = 0;

  async evaluate(ctx: EvalContext): Promise<AssertionResult[]> {
    const score = this.scores[this.callIndex] ?? 0.5;
    this.callIndex++;
    return ctx.assertions.map((a, i) => ({
      id: a.id,
      pass: i / ctx.assertions.length < score,
      reason: i / ctx.assertions.length < score ? "ok" : "fail",
    }));
  }
}

class MockLogger implements ILogger {
  iterations: IterationResult[] = [];
  states: RunState[] = [];

  logIteration(result: IterationResult): void {
    this.iterations.push(result);
  }

  writeState(state: RunState): void {
    this.states.push({ ...state });
  }

  loadState(): RunState | null {
    return null;
  }
}

class MockUI implements ITerminalUI {
  warnings: string[] = [];

  printStartup(): void {}
  printIteration(): void {}
  startSpinner(): void {}
  stopSpinner(): void {}
  printWarning(msg: string): void {
    this.warnings.push(msg);
  }
  printSummary(): void {}
}

function makeTestConfig(overrides: Partial<TaskConfig> = {}): TaskConfig {
  return {
    name: "test",
    description: "Test task",
    evalMode: "text",
    mutableFiles: ["file.txt"],
    generate: { command: "echo test > output.txt", outputFile: "output.txt" },
    assertions: [
      { id: "a1", description: "Assert 1" },
      { id: "a2", description: "Assert 2" },
    ],
    strategy: "Fix the code",
    targetScore: 0.95,
    maxIterations: 3,
    plateauThreshold: 3,
    ...overrides,
  };
}

describe("Orchestrator", () => {
  let dir: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "autoimprove-orch-test-"));
    await $`git init`.cwd(dir).quiet();
    await $`git config user.email "test@test.com"`.cwd(dir).quiet();
    await $`git config user.name "Test"`.cwd(dir).quiet();
    writeFileSync(join(dir, "file.txt"), "initial content");
    writeFileSync(join(dir, "output.txt"), "output");
    writeFileSync(join(dir, ".gitignore"), "output.txt\n");
    await $`git add -A`.cwd(dir).quiet();
    await $`git commit -m "initial"`.cwd(dir).quiet();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("commits on improvement", async () => {
    const optimizer = new MockOptimizer();
    optimizer.projectRoot = dir;
    const evaluator = new MockEvaluator();
    evaluator.scores = [1.0]; // Perfect score on first try

    const logger = new MockLogger();
    const ui = new MockUI();

    const orchestrator = new Orchestrator({
      optimizer,
      evaluator,
      logger,
      ui,
      config: makeTestConfig({ maxIterations: 1 }),
      projectRoot: dir,
      version: "0.1.0",
    });

    const state = await orchestrator.run();
    expect(state.bestScore).toBe(1.0);
    expect(state.status).toBe("completed");

    // Should have committed
    const log = await $`git log --oneline`.cwd(dir).text();
    expect(log).toContain("autoimprove:");
  });

  test("reverts on regression", async () => {
    const optimizer = new MockOptimizer();
    optimizer.projectRoot = dir;
    const evaluator = new MockEvaluator();
    evaluator.scores = [0.5, 0.3]; // Second iteration is worse

    const logger = new MockLogger();
    const ui = new MockUI();

    const orchestrator = new Orchestrator({
      optimizer,
      evaluator,
      logger,
      ui,
      config: makeTestConfig({ maxIterations: 2 }),
      projectRoot: dir,
      version: "0.1.0",
    });

    const state = await orchestrator.run();
    // Best score should be from iteration 1
    expect(state.bestScore).toBe(0.5);
    expect(state.iterations[1].improved).toBe(false);
  });

  test("stops at max iterations", async () => {
    const optimizer = new MockOptimizer();
    optimizer.projectRoot = dir;
    const evaluator = new MockEvaluator();
    evaluator.scores = [0.3, 0.4, 0.5]; // Improving but not reaching target

    const orchestrator = new Orchestrator({
      optimizer,
      evaluator,
      logger: new MockLogger(),
      ui: new MockUI(),
      config: makeTestConfig({ maxIterations: 3 }),
      projectRoot: dir,
      version: "0.1.0",
    });

    const state = await orchestrator.run();
    expect(state.iterations.length).toBe(3);
    expect(state.status).toBe("stopped");
    expect(state.stopReason).toContain("Max iterations");
  });

  test("model escalation to opus on plateau", async () => {
    const optimizer = new MockOptimizer();
    optimizer.projectRoot = dir;
    const evaluator = new MockEvaluator();
    // Same score for plateauThreshold iterations
    evaluator.scores = [0.5, 0.5, 0.5, 0.5];

    const orchestrator = new Orchestrator({
      optimizer,
      evaluator,
      logger: new MockLogger(),
      ui: new MockUI(),
      config: makeTestConfig({ maxIterations: 4, plateauThreshold: 3 }),
      projectRoot: dir,
      version: "0.1.0",
    });

    const state = await orchestrator.run();
    // After plateau, should have tried opus
    const models = optimizer.calls.map((c) => c.model);
    expect(models.some((m) => m === "opus")).toBe(true);
  });

  test("warns on 100% first eval", async () => {
    const optimizer = new MockOptimizer();
    optimizer.projectRoot = dir;
    const evaluator = new MockEvaluator();
    evaluator.scores = [1.0];

    const ui = new MockUI();

    const orchestrator = new Orchestrator({
      optimizer,
      evaluator,
      logger: new MockLogger(),
      ui,
      config: makeTestConfig({ maxIterations: 1 }),
      projectRoot: dir,
      version: "0.1.0",
    });

    await orchestrator.run();
    expect(ui.warnings.some((w) => w.includes("too lenient"))).toBe(true);
  });

  test("resume validates version", async () => {
    const orchestrator = new Orchestrator({
      optimizer: new MockOptimizer(),
      evaluator: new MockEvaluator(),
      logger: new MockLogger(),
      ui: new MockUI(),
      config: makeTestConfig(),
      projectRoot: dir,
      version: "0.1.0",
    });

    const badState: RunState = {
      version: "0.0.1",
      taskName: "test",
      startedAt: new Date().toISOString(),
      iterations: [],
      bestScore: 0,
      bestIteration: 0,
      status: "stopped",
    };

    expect(orchestrator.resume(badState)).rejects.toThrow("Version mismatch");
  });
});
