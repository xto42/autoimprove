import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { $ } from "bun";
import {
  isClean,
  commitFiles,
  revertFiles,
  getProjectRoot,
} from "../src/git-ops.js";

describe("git-ops", () => {
  let dir: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "autoimprove-git-test-"));
    await $`git init`.cwd(dir).quiet();
    await $`git config user.email "test@test.com"`.cwd(dir).quiet();
    await $`git config user.name "Test"`.cwd(dir).quiet();
    writeFileSync(join(dir, "file.txt"), "initial");
    await $`git add file.txt`.cwd(dir).quiet();
    await $`git commit -m "initial"`.cwd(dir).quiet();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("isClean returns true for clean repo", async () => {
    expect(await isClean(dir)).toBe(true);
  });

  test("isClean returns false for dirty repo", async () => {
    writeFileSync(join(dir, "file.txt"), "modified");
    expect(await isClean(dir)).toBe(false);
  });

  test("commitFiles commits specific files", async () => {
    writeFileSync(join(dir, "file.txt"), "updated");
    await commitFiles(dir, ["file.txt"], "autoimprove: iteration 1");
    expect(await isClean(dir)).toBe(true);
    const log = await $`git log --oneline`.cwd(dir).text();
    expect(log).toContain("autoimprove: iteration 1");
  });

  test("revertFiles restores file contents", async () => {
    writeFileSync(join(dir, "file.txt"), "modified");
    await revertFiles(dir, ["file.txt"]);
    const content = readFileSync(join(dir, "file.txt"), "utf-8");
    expect(content).toBe("initial");
  });

  test("getProjectRoot returns repo root", async () => {
    const root = await getProjectRoot(dir);
    // Resolve both to handle symlinks (e.g., /private/tmp vs /tmp on macOS)
    const { realpathSync } = await import("fs");
    expect(realpathSync(root)).toBe(realpathSync(dir));
  });
});
