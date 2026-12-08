import assert from "node:assert/strict";
import test from "node:test";
import {
  branchRows,
  matchingBranches,
  worktreeMatcher,
  worktreeTarget,
} from "../mods/repo-navigator/worktree-search.js";

const rows = branchRows(
  new Map([
    [
      "D:/dev/UI/.git",
      [
        { branch: "feature/search", path: "D:/trees/ui search" },
        { branch: "main", path: "D:/dev/UI" },
      ],
    ],
    [
      "/dev/server.git",
      [
        { branch: "(detached)", path: "/trees/detached" },
        { branch: "feature/search", path: "/trees/server-search" },
      ],
    ],
  ]),
);

test("search lists checked-out branches, including the main checkout and same-named branches", () => {
  assert.deepEqual(
    rows.map(({ branch, repo }) => [branch, repo]),
    [
      ["feature/search", "server"],
      ["feature/search", "UI"],
      ["main", "UI"],
    ],
  );
  assert.deepEqual(matchingBranches(rows, "", []), rows);
});

test("search matches terms across branch, repository and path, and skips queued worktrees", () => {
  assert.deepEqual(matchingBranches(rows, "  UI FEATURE/search ", []), [rows[1]]);
  assert.deepEqual(matchingBranches(rows, "/trees/server search", []), [rows[0]]);
  assert.deepEqual(matchingBranches(rows, "search", ["D:\\trees\\ui search"]), [rows[0]]);
  assert.deepEqual(matchingBranches(rows, "not checked out", []), []);
});

test("the panel filter can match a detached worktree by path and repository", () => {
  const tree = { branch: "(detached)", path: "/trees/detached" };
  assert(worktreeMatcher(" SERVER /trees ")(tree, "server"));
  assert(!worktreeMatcher("main")(tree, "server"));
  assert(worktreeMatcher("  ")(tree, "server"));
});

test("search reuses a space only if its cached folder is unchanged or the path matches", () => {
  const path = "D:/trees/ui search";
  const cached = { id: "alias", dir: "D:/other/ui search" };
  assert.equal(worktreeTarget(path, new Map([["alias", cached.dir]]), cached), "alias");
  assert.equal(worktreeTarget(path, new Map([["alias", "D:/different"]]), cached), null);
  assert.equal(worktreeTarget(path, new Map([["exact", "D:\\trees\\ui search"]]), cached), "exact");
  assert.equal(worktreeTarget(path, new Map([["different", "D:/trees/UI Search"]]), null), null);
});
