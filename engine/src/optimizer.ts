import { $ } from "bun";
import type { OptimizeContext, IOptimizer } from "./types.js";

const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

export class Optimizer implements IOptimizer {
  async optimize(ctx: OptimizeContext): Promise<void> {
    const prompt = this.composePrompt(ctx);

    const proc = Bun.spawn(
      [
        "claude",
        "-p",
        "--dangerously-skip-permissions",
        "--no-session-persistence",
      ],
      {
        stdin: new Blob([prompt]),
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          CLAUDE_MODEL: ctx.model,
        },
      }
    );

    const timeoutId = setTimeout(() => {
      proc.kill();
    }, TIMEOUT_MS);

    try {
      const exitCode = await proc.exited;
      clearTimeout(timeoutId);

      if (exitCode !== 0) {
        const stderr = await new Response(proc.stderr).text();
        throw new Error(
          `Optimizer exited with code ${exitCode}: ${stderr.slice(0, 500)}`
        );
      }
    } catch (error) {
      clearTimeout(timeoutId);
      throw error;
    }
  }

  private composePrompt(ctx: OptimizeContext): string {
    const sections: string[] = [];

    sections.push(`# Optimization Task (Iteration ${ctx.iteration})`);
    sections.push("");
    sections.push(`## Strategy`);
    sections.push(ctx.strategy);
    sections.push("");

    // Current score
    sections.push(
      `## Current Score: ${(ctx.currentScore * 100).toFixed(0)}%`
    );
    sections.push("");

    // Failed assertions
    if (ctx.failedAssertions.length > 0) {
      sections.push(`## Failed Assertions (fix these)`);
      for (const a of ctx.failedAssertions) {
        sections.push(`- **${a.id}**: ${a.reason}`);
      }
      sections.push("");
    }

    // All assertions for reference
    sections.push(`## All Assertions`);
    for (const a of ctx.allAssertions) {
      sections.push(`- ${a.id}: ${a.description}`);
    }
    sections.push("");

    // Mutable files
    sections.push(`## Files to Edit`);
    sections.push(
      "Edit ONLY these files. Read them, understand the code, and make targeted improvements."
    );
    sections.push("");
    for (const f of ctx.mutableFiles) {
      sections.push(`### ${f.path}`);
      sections.push("```");
      sections.push(f.content);
      sections.push("```");
      sections.push("");
    }

    // Read-only context
    if (ctx.readOnlyContext?.length) {
      sections.push(`## Reference Files (DO NOT EDIT)`);
      for (const f of ctx.readOnlyContext) {
        sections.push(`### ${f.path}`);
        sections.push("```");
        sections.push(f.content);
        sections.push("```");
        sections.push("");
      }
    }

    sections.push(`## Instructions`);
    sections.push(
      "Make targeted edits to the mutable files to fix the failing assertions while keeping passing assertions working. Make the smallest changes necessary."
    );

    return sections.join("\n");
  }
}
