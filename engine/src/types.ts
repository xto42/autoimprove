export interface Assertion {
  id: string;
  description: string;
}

export interface AssertionResult {
  id: string;
  pass: boolean;
  reason: string;
}

export interface TaskConfig {
  name: string;
  description: string;
  evalMode: "visual" | "text";
  mutableFiles: string[];
  readOnlyContext?: string[];
  fixture?: string;
  generate: {
    command: string;
    outputFile: string;
  };
  screenshot?: {
    command: string;
    outputPattern: string;
  };
  assertions: Assertion[];
  assertionPacks?: string[];
  strategy: string;
  targetScore: number;
  maxIterations: number;
  plateauThreshold: number;
}

export interface ScoreResult {
  score: number;
  passing: number;
  total: number;
}

export interface IterationResult {
  iteration: number;
  score: number;
  passing: number;
  total: number;
  results: AssertionResult[];
  improved: boolean;
  model: string;
  timestamp: string;
}

export interface RunState {
  version: string;
  taskName: string;
  startedAt: string;
  iterations: IterationResult[];
  bestScore: number;
  bestIteration: number;
  status: "running" | "completed" | "stopped" | "failed";
  stopReason?: string;
}

export interface IterationSummary {
  iteration: number;
  linesAdded: number;
  linesRemoved: number;
  summary: string;
}

export interface OptimizeContext {
  strategy: string;
  mutableFiles: { path: string; content: string }[];
  readOnlyContext?: { path: string; content: string }[];
  failedAssertions: AssertionResult[];
  allAssertions: Assertion[];
  currentScore: number;
  iteration: number;
  model: string;
}

export interface EvalContext {
  mode: "visual" | "text";
  assertions: Assertion[];
  imagePath?: string;
  textContent?: string;
}

export interface IOptimizer {
  optimize(ctx: OptimizeContext): Promise<void>;
}

export interface IEvaluator {
  evaluate(ctx: EvalContext): Promise<AssertionResult[]>;
}

export interface ILogger {
  logIteration(result: IterationResult): void;
  writeState(state: RunState): void;
  loadState(taskName: string): RunState | null;
}

export interface ITerminalUI {
  printStartup(config: TaskConfig, version: string): void;
  printIteration(result: IterationResult, bestScore: number): void;
  startSpinner(message: string): void;
  stopSpinner(): void;
  printWarning(message: string): void;
  printSummary(state: RunState, summaries: IterationSummary[]): void;
}
