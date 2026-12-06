// Run: node lib/repo.test.js
import assert from "node:assert";
import { checkoutResolver } from "./checkout-id.js";
import {
  slugFromRemote,
  parseWorktrees,
  folderName,
  inside,
  branchFor,
  worktreePath,
  spaceFor,
} from "./repo.js";

assert.equal(slugFromRemote("git@github.com:Acme/widgets.git"), "acme/widgets");
assert.equal(slugFromRemote("https://github.com/o/r"), "o/r");
assert.equal(slugFromRemote("https://x-access-token:abc@github.com/o/r.git\n"), "o/r");
assert.equal(slugFromRemote("ssh://git@github.com/o/r.git"), "o/r");
assert.equal(slugFromRemote(""), null);

const wts = parseWorktrees(
  `worktree /r/main\nHEAD a\nbranch refs/heads/main\n\nworktree /r/old\nprunable gone\n\nworktree /w/feat\nHEAD b\ndetached\n\nworktree /w/x\nHEAD c\nbranch refs/heads/feat/x\n`,
);
assert.deepEqual(wts, [
  { path: "/r/main", branch: "main" },
  { path: "/w/feat", branch: null },
  { path: "/w/x", branch: "feat/x" },
]);

assert.equal(branchFor({ number: 7, headRef: "feat/x", cross: false }), "feat/x");
assert.equal(branchFor({ number: 7, headRef: "main", cross: true }), "pr-7");
const path = (branch, repo = "widgets", pr = { repo: "acme/widgets", number: 7 }) =>
  worktreePath("/h", repo, branch, pr);
assert.match(
  path("ISSUE-1/fix it"),
  /^\/h\/\.herdr\/worktrees\/repo-widgets\/pr-7-ISSUE-1-fix-it-[a-f0-9]{20}$/,
);
assert.notEqual(path("feature/a"), path("feature-a"));
assert.notEqual(path("Feature-a").toLowerCase(), path("feature-a").toLowerCase());
assert.notEqual(path("main"), path("main", "widgets", { repo: "other/widgets", number: 7 }));
assert.match(path("NUL", "CON"), /\/repo-CON\/pr-7-NUL-[a-f0-9]+$/);
assert(
  path("x".repeat(1000), "x".repeat(1000))
    .split("/")
    .every((part) => part.length < 80),
);

const spaces = [
  { id: "s1", tabs: [{ id: "t1" }], folder: "/r/main" },
  { id: "s2", tabs: [{ id: "t2" }], folder: "/x" },
  { id: "s3", machine: "mini", tabs: [], folder: "/w/x" },
];
const panes = [
  { tab: "t1", cwd: "/r/main" },
  { tab: "t2", cwd: "/w/x/sub" },
];
const all = ["/r/main", "/w/x"];
const resolver = checkoutResolver((_program, _args) => ({
  code: 0,
  stdout: `/w/x\n/git/x\nsub/\n`,
}));
assert.equal((await spaceFor("/w/x", all, spaces, panes, resolver)).id, "s2"); // pane inside the worktree
assert.equal((await spaceFor("/r/main", all, spaces, panes, resolver)).id, "s1");
assert.equal(await spaceFor("/w/feat", all, spaces, panes, resolver), undefined); // no space open: caller makes one
assert.equal(folderName("D:\\Dev\\My Repo\\"), "My Repo");
assert.equal(inside("d:\\dev\\My Repo\\src", "D:/Dev/My Repo/"), true);
assert.equal(inside("D:\\dev\\repo-two", "D:/dev/repo"), false);
assert.equal(inside("/Dev/src", "/dev"), false);
assert.deepEqual(parseWorktrees("worktree D:/dev/repo\r\nbranch refs/heads/main\r\n\r\n"), [
  { path: "D:/dev/repo", branch: "main" },
]);
console.log("ok");
