import { describe, test, expect } from "bun:test";
import { calculateScore, detectPlateau } from "../src/scorer.js";

describe("calculateScore", () => {
  test("returns 0 for empty results", () => {
    const result = calculateScore([]);
    expect(result.score).toBe(0);
    expect(result.passing).toBe(0);
    expect(result.total).toBe(0);
  });

  test("calculates correct score for mixed results", () => {
    const result = calculateScore([
      { id: "a", pass: true, reason: "ok" },
      { id: "b", pass: false, reason: "fail" },
      { id: "c", pass: true, reason: "ok" },
      { id: "d", pass: true, reason: "ok" },
    ]);
    expect(result.score).toBe(0.75);
    expect(result.passing).toBe(3);
    expect(result.total).toBe(4);
  });

  test("returns 1.0 for all passing", () => {
    const result = calculateScore([
      { id: "a", pass: true, reason: "ok" },
      { id: "b", pass: true, reason: "ok" },
    ]);
    expect(result.score).toBe(1.0);
    expect(result.passing).toBe(2);
  });

  test("returns 0 for all failing", () => {
    const result = calculateScore([
      { id: "a", pass: false, reason: "fail" },
      { id: "b", pass: false, reason: "fail" },
    ]);
    expect(result.score).toBe(0);
    expect(result.passing).toBe(0);
  });
});

describe("detectPlateau", () => {
  test("returns false when not enough data", () => {
    expect(detectPlateau([0.5, 0.6], 5)).toBe(false);
  });

  test("returns true when scores are constant", () => {
    expect(detectPlateau([0.5, 0.6, 0.7, 0.7, 0.7, 0.7, 0.7], 5)).toBe(true);
  });

  test("returns false when scores are improving", () => {
    expect(detectPlateau([0.5, 0.6, 0.7, 0.8, 0.9], 5)).toBe(false);
  });

  test("returns true when last N are same", () => {
    expect(detectPlateau([0.3, 0.5, 0.5, 0.5], 3)).toBe(true);
  });

  test("returns false when there's a recent improvement", () => {
    expect(detectPlateau([0.5, 0.5, 0.5, 0.6, 0.5], 3)).toBe(false);
  });
});
