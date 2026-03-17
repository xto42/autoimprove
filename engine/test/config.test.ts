import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { loadTaskConfig, validatePaths } from "../src/config.js";

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "autoimprove-test-"));
  mkdirSync(join(dir, ".autoimprove", "tasks"), { recursive: true });
  return dir;
}

function writeTask(dir: string, name: string, config: Record<string, unknown>): void {
  writeFileSync(
    join(dir, ".autoimprove", "tasks", `${name}.json`),
    JSON.stringify(config)
  );
}

const VALID_TASK = {
  name: "test-task",
  description: "A test task",
  evalMode: "text",
  mutableFiles: ["src/app.ts"],
  generate: { command: "echo hello", outputFile: "output.txt" },
  assertions: [{ id: "test", description: "Test assertion" }],
  strategy: "Fix the code",
};

describe("loadTaskConfig", () => {
  let dir: string;

  beforeEach(() => {
    dir = makeTempProject();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("loads a valid task config with defaults", () => {
    writeTask(dir, "test-task", VALID_TASK);
    const config = loadTaskConfig(dir, "test-task");
    expect(config.name).toBe("test-task");
    expect(config.targetScore).toBe(0.95);
    expect(config.maxIterations).toBe(100);
    expect(config.plateauThreshold).toBe(5);
  });

  test("applies custom values over defaults", () => {
    writeTask(dir, "custom", {
      ...VALID_TASK,
      name: "custom",
      targetScore: 0.8,
      maxIterations: 50,
      plateauThreshold: 3,
    });
    const config = loadTaskConfig(dir, "custom");
    expect(config.targetScore).toBe(0.8);
    expect(config.maxIterations).toBe(50);
    expect(config.plateauThreshold).toBe(3);
  });

  test("throws on missing task file", () => {
    expect(() => loadTaskConfig(dir, "nonexistent")).toThrow("Task not found");
  });

  test("throws on missing required fields", () => {
    writeTask(dir, "bad", { name: "bad" });
    expect(() => loadTaskConfig(dir, "bad")).toThrow("Missing required field");
  });

  test("throws on invalid evalMode", () => {
    writeTask(dir, "bad-mode", { ...VALID_TASK, evalMode: "invalid" });
    expect(() => loadTaskConfig(dir, "bad-mode")).toThrow("Invalid evalMode");
  });

  test("throws on empty mutableFiles", () => {
    writeTask(dir, "empty-files", { ...VALID_TASK, mutableFiles: [] });
    expect(() => loadTaskConfig(dir, "empty-files")).toThrow("non-empty array");
  });

  test("throws on visual mode without screenshot config", () => {
    writeTask(dir, "visual-no-screenshot", {
      ...VALID_TASK,
      evalMode: "visual",
    });
    expect(() => loadTaskConfig(dir, "visual-no-screenshot")).toThrow("screenshot");
  });

  test("throws when assertions and assertionPacks are both missing", () => {
    const { assertions, ...noAssertions } = VALID_TASK;
    writeTask(dir, "no-assertions", noAssertions);
    expect(() => loadTaskConfig(dir, "no-assertions")).toThrow(
      'Must provide "assertions" or "assertionPacks"'
    );
  });

  test("merges assertion packs with inline assertions", () => {
    const assertionsDir = join(dir, "assertions");
    mkdirSync(assertionsDir, { recursive: true });
    writeFileSync(
      join(assertionsDir, "test-pack.json"),
      JSON.stringify([
        { id: "pack-1", description: "Pack assertion 1" },
        { id: "test", description: "Duplicate — should be skipped" },
      ])
    );

    writeTask(dir, "with-pack", {
      ...VALID_TASK,
      assertionPacks: ["test-pack"],
    });

    const config = loadTaskConfig(dir, "with-pack", assertionsDir);
    expect(config.assertions).toHaveLength(2); // "test" (inline) + "pack-1"
    expect(config.assertions.find((a) => a.id === "pack-1")).toBeTruthy();
    // Inline "test" should win over pack "test"
    expect(config.assertions.find((a) => a.id === "test")?.description).toBe(
      "Test assertion"
    );
  });
});

describe("validatePaths", () => {
  test("rejects mutable files outside project root", () => {
    const config = {
      ...VALID_TASK,
      mutableFiles: ["../../etc/passwd"],
      targetScore: 0.95,
      maxIterations: 100,
      plateauThreshold: 5,
    };
    expect(() => validatePaths("/tmp/project", config as any)).toThrow(
      "outside project root"
    );
  });

  test("accepts mutable files inside project root", () => {
    const config = {
      ...VALID_TASK,
      mutableFiles: ["src/app.ts"],
      targetScore: 0.95,
      maxIterations: 100,
      plateauThreshold: 5,
    };
    expect(() => validatePaths("/tmp/project", config as any)).not.toThrow();
  });
});
