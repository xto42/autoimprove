import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";
import type { IterationResult, RunState, ILogger } from "./types.js";

export class Logger implements ILogger {
  private runsDir: string;

  constructor(projectRoot: string) {
    this.runsDir = join(projectRoot, ".autoimprove", "runs");
    mkdirSync(this.runsDir, { recursive: true });
  }

  logIteration(result: IterationResult): void {
    const line = JSON.stringify(result);
    process.stdout.write(line + "\n");
  }

  writeState(state: RunState): void {
    const resultsPath = join(this.runsDir, "results.json");
    const lastRunPath = join(this.runsDir, "last-run.json");
    const data = JSON.stringify(state, null, 2);
    writeFileSync(resultsPath, data);
    writeFileSync(lastRunPath, data);
  }

  loadState(taskName: string): RunState | null {
    const resultsPath = join(this.runsDir, "results.json");
    if (!existsSync(resultsPath)) return null;

    const data = JSON.parse(readFileSync(resultsPath, "utf-8")) as RunState;
    if (data.taskName !== taskName) return null;

    return data;
  }
}
