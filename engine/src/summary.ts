import type { IterationSummary } from "./types.js";
import { getAutoimproveCommits, getDiffStat } from "./git-ops.js";

export async function generateSummaries(
  cwd: string
): Promise<IterationSummary[]> {
  const commits = await getAutoimproveCommits(cwd);
  const summaries: IterationSummary[] = [];

  for (const commit of commits) {
    const iterMatch = commit.message.match(/autoimprove: iteration (\d+)/);
    if (!iterMatch) continue;

    const iteration = parseInt(iterMatch[1], 10);

    try {
      const stat = await getDiffStat(cwd, commit.hash);
      const summary = describeDiff(stat.added, stat.removed);
      summaries.push({
        iteration,
        linesAdded: stat.added,
        linesRemoved: stat.removed,
        summary,
      });
    } catch {
      // Skip commits we can't diff (e.g., initial commit)
    }
  }

  return summaries.sort((a, b) => a.iteration - b.iteration);
}

function describeDiff(added: number, removed: number): string {
  const net = added - removed;
  if (added === 0 && removed === 0) return "No changes";
  if (removed === 0) return `Added ${added} lines`;
  if (added === 0) return `Removed ${removed} lines`;
  if (net > 0) return `Modified code (+${added}/-${removed})`;
  if (net < 0) return `Refactored code (+${added}/-${removed})`;
  return `Restructured code (+${added}/-${removed})`;
}
