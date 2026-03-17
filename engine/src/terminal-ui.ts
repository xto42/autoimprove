import type {
  TaskConfig,
  IterationResult,
  RunState,
  IterationSummary,
  ITerminalUI,
} from "./types.js";

const RESET = "\x1b[0m";
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export class TerminalUI implements ITerminalUI {
  private spinnerInterval: ReturnType<typeof setInterval> | null = null;
  private spinnerFrame = 0;

  printStartup(config: TaskConfig, version: string): void {
    const lines = [
      "",
      `${BOLD}autoimprove v${version}${RESET}`,
      `${DIM}────────────────────────────────────${RESET}`,
      `Task:       ${config.name}`,
      `Mode:       ${config.evalMode}`,
      `Files:      ${config.mutableFiles.join(", ")}`,
      `Assertions: ${config.assertions.length}`,
      `Target:     ${(config.targetScore * 100).toFixed(0)}%`,
      `Max iter:   ${config.maxIterations}`,
      `Plateau:    ${config.plateauThreshold} iterations`,
      `${DIM}────────────────────────────────────${RESET}`,
      "",
    ];
    this.write(lines.join("\n"));
  }

  printIteration(result: IterationResult, bestScore: number): void {
    const icon = result.improved
      ? `${GREEN}✓${RESET}`
      : result.score === bestScore && result.iteration > 1
        ? `${YELLOW}○${RESET}`
        : `${RED}✗${RESET}`;

    const pct = (result.score * 100).toFixed(0).padStart(3);
    const bar = this.makeBar(result.score, 20);
    const count = `${result.passing}/${result.total}`;
    const model = `${DIM}${result.model}${RESET}`;
    const iter = `#${String(result.iteration).padStart(3)}`;

    this.write(`  ${icon} ${iter}  ${pct}% ${bar} ${count}  ${model}\n`);
  }

  startSpinner(message: string): void {
    this.stopSpinner();
    this.spinnerFrame = 0;
    this.spinnerInterval = setInterval(() => {
      const frame = SPINNER_FRAMES[this.spinnerFrame % SPINNER_FRAMES.length];
      process.stderr.write(`\r  ${CYAN}${frame}${RESET} ${message}`);
      this.spinnerFrame++;
    }, 80);
  }

  stopSpinner(): void {
    if (this.spinnerInterval) {
      clearInterval(this.spinnerInterval);
      this.spinnerInterval = null;
      process.stderr.write("\r\x1b[K"); // Clear the line
    }
  }

  printWarning(message: string): void {
    this.write(`  ${YELLOW}⚠${RESET} ${message}\n`);
  }

  printSummary(state: RunState, summaries: IterationSummary[]): void {
    const lines = [
      "",
      `${DIM}────────────────────────────────────${RESET}`,
      `${BOLD}Run complete${RESET}`,
      `Status:     ${state.status}${state.stopReason ? ` (${state.stopReason})` : ""}`,
      `Best score: ${(state.bestScore * 100).toFixed(0)}% (iteration #${state.bestIteration})`,
      `Iterations: ${state.iterations.length}`,
    ];

    // Show failing assertions from the best iteration
    const best = state.iterations.find((i) => i.iteration === state.bestIteration);
    if (best) {
      const failing = best.results.filter((r) => !r.pass);
      if (failing.length > 0) {
        lines.push("");
        lines.push(`${RED}Failing assertions:${RESET}`);
        for (const f of failing) {
          lines.push(`  ${RED}✗${RESET} ${f.id}: ${f.reason}`);
        }
      }
    }

    // Show improvement summaries
    if (summaries.length > 0) {
      lines.push("");
      lines.push(`${GREEN}Improvements:${RESET}`);
      for (const s of summaries) {
        lines.push(
          `  #${s.iteration}: ${s.summary} ${DIM}(+${s.linesAdded}/-${s.linesRemoved})${RESET}`
        );
      }
    }

    lines.push(`${DIM}────────────────────────────────────${RESET}`);
    lines.push("");
    this.write(lines.join("\n"));
  }

  private makeBar(score: number, width: number): string {
    const filled = Math.round(score * width);
    const empty = width - filled;
    const color = score >= 0.9 ? GREEN : score >= 0.5 ? YELLOW : RED;
    return `${color}${"█".repeat(filled)}${DIM}${"░".repeat(empty)}${RESET}`;
  }

  private write(text: string): void {
    process.stderr.write(text);
  }
}
