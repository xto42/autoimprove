import type { AssertionResult, ScoreResult } from "./types.js";

export function calculateScore(results: AssertionResult[]): ScoreResult {
  if (results.length === 0) {
    return { score: 0, passing: 0, total: 0 };
  }

  const passing = results.filter((r) => r.pass).length;
  return {
    score: passing / results.length,
    passing,
    total: results.length,
  };
}

export function detectPlateau(scores: number[], threshold: number): boolean {
  if (scores.length < threshold) return false;

  const recent = scores.slice(-threshold);
  const best = Math.max(...recent);
  return recent.every((s) => s <= best && s === recent[0]);
}
