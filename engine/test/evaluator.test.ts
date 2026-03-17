import { describe, test, expect } from "bun:test";
import type { EvalContext, AssertionResult, IEvaluator } from "../src/types.js";

// Mock evaluator for testing response parsing logic
class MockEvaluator implements IEvaluator {
  private mockResults: AssertionResult[];

  constructor(mockResults: AssertionResult[]) {
    this.mockResults = mockResults;
  }

  async evaluate(ctx: EvalContext): Promise<AssertionResult[]> {
    // Simulate the validation logic from the real evaluator
    const expectedIds = new Set(ctx.assertions.map((a) => a.id));
    const results = [...this.mockResults];

    // Add missing assertions as failing
    for (const id of expectedIds) {
      if (!results.find((r) => r.id === id)) {
        results.push({ id, pass: false, reason: "Not evaluated by model" });
      }
    }

    // Filter to only expected assertions
    return results.filter((r) => expectedIds.has(r.id));
  }
}

describe("Evaluator", () => {
  test("returns all assertions when model returns complete results", async () => {
    const evaluator = new MockEvaluator([
      { id: "a", pass: true, reason: "ok" },
      { id: "b", pass: false, reason: "fail" },
    ]);

    const results = await evaluator.evaluate({
      mode: "text",
      assertions: [
        { id: "a", description: "Assert A" },
        { id: "b", description: "Assert B" },
      ],
      textContent: "test content",
    });

    expect(results).toHaveLength(2);
    expect(results.find((r) => r.id === "a")?.pass).toBe(true);
    expect(results.find((r) => r.id === "b")?.pass).toBe(false);
  });

  test("adds missing assertions as failing", async () => {
    const evaluator = new MockEvaluator([
      { id: "a", pass: true, reason: "ok" },
    ]);

    const results = await evaluator.evaluate({
      mode: "text",
      assertions: [
        { id: "a", description: "Assert A" },
        { id: "b", description: "Assert B" },
      ],
      textContent: "test content",
    });

    expect(results).toHaveLength(2);
    expect(results.find((r) => r.id === "b")?.pass).toBe(false);
    expect(results.find((r) => r.id === "b")?.reason).toBe(
      "Not evaluated by model"
    );
  });

  test("filters out unexpected assertion IDs", async () => {
    const evaluator = new MockEvaluator([
      { id: "a", pass: true, reason: "ok" },
      { id: "extra", pass: true, reason: "should be filtered" },
    ]);

    const results = await evaluator.evaluate({
      mode: "text",
      assertions: [{ id: "a", description: "Assert A" }],
      textContent: "test content",
    });

    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("a");
  });
});
