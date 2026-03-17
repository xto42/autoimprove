import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "fs";
import type { EvalContext, AssertionResult, IEvaluator } from "./types.js";

const EVAL_TOOL = {
  name: "submit_evaluation" as const,
  description: "Submit the evaluation results for all assertions.",
  input_schema: {
    type: "object" as const,
    properties: {
      results: {
        type: "array" as const,
        items: {
          type: "object" as const,
          properties: {
            id: { type: "string" as const, description: "The assertion ID" },
            pass: { type: "boolean" as const, description: "Whether the assertion passes" },
            reason: {
              type: "string" as const,
              description: "Brief reason for the pass/fail decision",
            },
          },
          required: ["id", "pass", "reason"],
        },
      },
    },
    required: ["results"],
  },
};

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 2000;

export class Evaluator implements IEvaluator {
  private client: Anthropic;
  private model: string;

  constructor(apiKey: string, model = "claude-haiku-4-5-20251001") {
    this.client = new Anthropic({ apiKey });
    this.model = model;
  }

  async evaluate(ctx: EvalContext): Promise<AssertionResult[]> {
    const assertionList = ctx.assertions
      .map((a) => `- ${a.id}: ${a.description}`)
      .join("\n");

    const systemPrompt = `You are an evaluator. Given content and a list of assertions, determine if each assertion passes or fails. Be strict and objective. Call the submit_evaluation tool with your results.`;

    const userContent = this.buildUserContent(ctx, assertionList);

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: 4096,
          system: systemPrompt,
          tools: [EVAL_TOOL],
          tool_choice: { type: "tool", name: "submit_evaluation" },
          messages: [{ role: "user", content: userContent }],
        });

        return this.parseResponse(response, ctx);
      } catch (error) {
        lastError = error as Error;
        if (this.isRateLimitError(error)) {
          const delay = BASE_DELAY_MS * Math.pow(2, attempt);
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        throw error;
      }
    }

    throw lastError || new Error("Evaluation failed after retries");
  }

  private buildUserContent(
    ctx: EvalContext,
    assertionList: string
  ): Anthropic.MessageCreateParams["messages"][0]["content"] {
    if (ctx.mode === "visual" && ctx.imagePath) {
      const imageData = readFileSync(ctx.imagePath);
      const base64 = imageData.toString("base64");
      const mediaType = ctx.imagePath.endsWith(".png") ? "image/png" : "image/jpeg";

      return [
        {
          type: "image",
          source: { type: "base64", media_type: mediaType, data: base64 },
        },
        {
          type: "text",
          text: `Evaluate this image against the following assertions:\n\n${assertionList}\n\nFor each assertion, determine if it passes or fails based on what you see in the image. Call submit_evaluation with your results.`,
        },
      ];
    }

    const text = ctx.textContent || "";
    return `Evaluate this content against the following assertions:\n\n${assertionList}\n\nContent to evaluate:\n\`\`\`\n${text}\n\`\`\`\n\nFor each assertion, determine if it passes or fails. Call submit_evaluation with your results.`;
  }

  private parseResponse(
    response: Anthropic.Message,
    ctx: EvalContext
  ): AssertionResult[] {
    for (const block of response.content) {
      if (block.type === "tool_use" && block.name === "submit_evaluation") {
        const input = block.input as { results: AssertionResult[] };
        return this.validateResults(input.results, ctx);
      }
    }

    throw new Error("Evaluator did not call submit_evaluation tool");
  }

  private validateResults(
    results: AssertionResult[],
    ctx: EvalContext
  ): AssertionResult[] {
    const expectedIds = new Set(ctx.assertions.map((a) => a.id));
    const returnedIds = new Set(results.map((r) => r.id));

    // Check all expected IDs are present
    for (const id of expectedIds) {
      if (!returnedIds.has(id)) {
        // Add missing assertion as failing
        results.push({ id, pass: false, reason: "Not evaluated by model" });
      }
    }

    // Filter to only expected assertions
    return results.filter((r) => expectedIds.has(r.id));
  }

  private isRateLimitError(error: unknown): boolean {
    if (error instanceof Anthropic.RateLimitError) return true;
    if (error instanceof Error && error.message.includes("rate_limit")) return true;
    return false;
  }
}
