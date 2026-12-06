import { checkoutUsage } from "./checkout-usage.js";
import { createHash } from "crypto";
import { exactPath } from "./paths.js";
export { folderName, inside } from "./paths.js";

// Pure: git remotes, worktree lists and where a PR's checkout lives.

// "git@github.com:Owner/Repo.git", "https://tok@github.com/Owner/Repo" … → "owner/repo".
export const slugFromRemote = (url) => {
  const m = /[:/]([^/:]+\/[^/:]+?)(?:\.git)?\/?$/.exec((url ?? "").trim());
  return m ? m[1].toLowerCase() : null;
};

// `git worktree list --porcelain [-z]` → [{ path, branch|null }], bare and prunable ones left out.
export function parseWorktrees(text) {
  const out = [];
  const nul = text?.includes("\0");
  const blocks = nul ? text.split("\0\0") : (text ?? "").replaceAll("\r\n", "\n").split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split(nul ? "\0" : "\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch =
      lines
        .find((l) => l.startsWith("branch "))
        ?.slice(7)
        .replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch });
  }
  return out;
}

// A fork's branch name could clash with one of ours (its `main`), so forks get pr-<n>.
export const branchFor = (pr) => (pr.cross ? `pr-${pr.number}` : pr.headRef);

// The readable prefix is not an identifier: punctuation, case, and truncation can collide.
const label = (value) => value.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40);
export function worktreePath(home, repo, branch, pr) {
  if (!Number.isSafeInteger(pr.number) || pr.number <= 0) throw Error("Invalid PR number");
  const identity = JSON.stringify([pr.repo.toLowerCase(), pr.number, branch]);
  const digest = createHash("sha256").update(identity).digest("hex").slice(0, 20);
  return `${home}/.herdr/worktrees/repo-${label(repo)}/pr-${pr.number}-${label(branch)}-${digest}`;
}

export async function removalTarget(path, spaces, panes, resolver) {
  const { linked, inUse, unknown } = await checkoutUsage(path, spaces, panes, resolver);
  if (unknown || inUse || linked.length > 1) return { blocked: true };
  if (!linked.length) return { dialog: null };
  // Without folder the dialog targets the first terminal's live directory.
  return { dialog: { action: "remove", space: linked[0].id, folder: path } };
}

// The open space showing a checkout: its first terminal sits in it (the deepest checkout wins,
// so the main checkout's space doesn't claim a worktree nested below it).
export async function spaceFor(path, allPaths, spaceList, paneList, resolver) {
  const places = spaceList
    .filter((s) => !s.machine)
    .map((space) => {
      const tabs = new Set((space.tabs ?? []).map((t) => t.id));
      return { space, cwd: paneList.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder };
    });
  const exact = places.find(({ cwd }) => exactPath(cwd) === exactPath(path));
  if (exact) return exact.space;
  for (const { space, cwd } of places) {
    if ((await resolver.resolve(cwd, allPaths)) === path) return space;
  }
}
