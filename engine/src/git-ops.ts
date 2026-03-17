import { $ } from "bun";

export async function isClean(cwd: string): Promise<boolean> {
  const result = await $`git status --porcelain`.cwd(cwd).text();
  return result.trim() === "";
}

export async function commitFiles(
  cwd: string,
  files: string[],
  message: string
): Promise<void> {
  await $`git add ${files}`.cwd(cwd);
  await $`git commit -m ${message}`.cwd(cwd);
}

export async function revertFiles(cwd: string, files: string[]): Promise<void> {
  await $`git checkout -- ${files}`.cwd(cwd);
}

export async function getProjectRoot(cwd: string): Promise<string> {
  const result = await $`git rev-parse --show-toplevel`.cwd(cwd).text();
  return result.trim();
}

export async function getAutoimproveCommits(
  cwd: string
): Promise<{ hash: string; message: string }[]> {
  const result = await $`git log --oneline --grep=autoimprove:`.cwd(cwd).text();
  return result
    .trim()
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const spaceIndex = line.indexOf(" ");
      return {
        hash: line.slice(0, spaceIndex),
        message: line.slice(spaceIndex + 1),
      };
    });
}

export async function getDiff(
  cwd: string,
  fromHash: string,
  toHash: string
): Promise<string> {
  const result = await $`git diff ${fromHash} ${toHash}`.cwd(cwd).text();
  return result;
}

export async function getDiffStat(
  cwd: string,
  hash: string
): Promise<{ added: number; removed: number }> {
  const result = await $`git diff --numstat ${hash}~1 ${hash}`.cwd(cwd).text();
  let added = 0;
  let removed = 0;
  for (const line of result.trim().split("\n")) {
    if (!line) continue;
    const [a, r] = line.split("\t");
    if (a !== "-") added += parseInt(a, 10);
    if (r !== "-") removed += parseInt(r, 10);
  }
  return { added, removed };
}
