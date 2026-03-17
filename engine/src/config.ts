import { readFileSync, existsSync } from "fs";
import { join, resolve, relative } from "path";
import type { TaskConfig, Assertion } from "./types.js";

const DEFAULTS = {
  targetScore: 0.95,
  maxIterations: 100,
  plateauThreshold: 5,
};

export function loadTaskConfig(
  projectRoot: string,
  taskName: string,
  assertionsDir?: string
): TaskConfig {
  const taskPath = join(projectRoot, ".autoimprove", "tasks", `${taskName}.json`);
  if (!existsSync(taskPath)) {
    throw new Error(`Task not found: ${taskPath}`);
  }

  const raw = JSON.parse(readFileSync(taskPath, "utf-8"));
  validate(raw, taskPath);

  const config: TaskConfig = {
    name: raw.name,
    description: raw.description,
    evalMode: raw.evalMode,
    mutableFiles: raw.mutableFiles,
    readOnlyContext: raw.readOnlyContext,
    fixture: raw.fixture,
    generate: raw.generate,
    screenshot: raw.screenshot,
    assertions: raw.assertions || [],
    assertionPacks: raw.assertionPacks,
    strategy: raw.strategy,
    targetScore: raw.targetScore ?? DEFAULTS.targetScore,
    maxIterations: raw.maxIterations ?? DEFAULTS.maxIterations,
    plateauThreshold: raw.plateauThreshold ?? DEFAULTS.plateauThreshold,
  };

  // Merge assertion packs
  if (config.assertionPacks?.length) {
    const dir = assertionsDir || join(projectRoot, "assertions");
    const packed = loadAssertionPacks(dir, config.assertionPacks);
    config.assertions = mergeAssertions(config.assertions, packed);
  }

  // Validate paths
  validatePaths(projectRoot, config);

  return config;
}

function validate(raw: Record<string, unknown>, path: string): void {
  const required = ["name", "evalMode", "mutableFiles", "generate", "strategy"];
  for (const field of required) {
    if (!(field in raw)) {
      throw new Error(`Missing required field "${field}" in ${path}`);
    }
  }

  if (raw.evalMode !== "visual" && raw.evalMode !== "text") {
    throw new Error(`Invalid evalMode "${raw.evalMode}" in ${path}. Must be "visual" or "text".`);
  }

  if (!Array.isArray(raw.mutableFiles) || raw.mutableFiles.length === 0) {
    throw new Error(`mutableFiles must be a non-empty array in ${path}`);
  }

  const gen = raw.generate as Record<string, unknown>;
  if (!gen?.command || !gen?.outputFile) {
    throw new Error(`generate must have "command" and "outputFile" in ${path}`);
  }

  if (raw.evalMode === "visual" && !raw.screenshot) {
    throw new Error(`Visual eval mode requires a "screenshot" config in ${path}`);
  }

  if (!raw.assertions && !raw.assertionPacks) {
    throw new Error(`Must provide "assertions" or "assertionPacks" in ${path}`);
  }
}

export function validatePaths(projectRoot: string, config: TaskConfig): void {
  const root = resolve(projectRoot);

  for (const file of config.mutableFiles) {
    const resolved = resolve(root, file);
    const rel = relative(root, resolved);
    if (rel.startsWith("..") || resolve(resolved) !== resolved.replace(/\/$/, "")) {
      // Double-check: resolved path must be under project root
    }
    if (!resolved.startsWith(root)) {
      throw new Error(
        `Mutable file "${file}" resolves outside project root. Resolved: ${resolved}`
      );
    }
  }
}

function loadAssertionPacks(dir: string, packNames: string[]): Assertion[] {
  const results: Assertion[] = [];
  for (const name of packNames) {
    const packPath = join(dir, `${name}.json`);
    if (!existsSync(packPath)) {
      throw new Error(`Assertion pack not found: ${packPath}`);
    }
    const pack = JSON.parse(readFileSync(packPath, "utf-8"));
    if (!Array.isArray(pack)) {
      throw new Error(`Assertion pack ${packPath} must be a JSON array`);
    }
    results.push(...pack);
  }
  return results;
}

function mergeAssertions(inline: Assertion[], packed: Assertion[]): Assertion[] {
  const seen = new Set<string>();
  const merged: Assertion[] = [];

  // Inline assertions take priority
  for (const a of inline) {
    if (!seen.has(a.id)) {
      seen.add(a.id);
      merged.push(a);
    }
  }

  for (const a of packed) {
    if (!seen.has(a.id)) {
      seen.add(a.id);
      merged.push(a);
    }
  }

  return merged;
}
