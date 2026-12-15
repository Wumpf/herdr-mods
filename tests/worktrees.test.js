import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdtemp, mkdir, writeFile, rm, realpath, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { relativeToFolder } from "../mods/reviewer/paths.js";
import { localPanes, mainCheckout, rootCandidates } from "../mods/github-prs/lib/locate.js";
import {
  parseWorktrees,
  folderName,
  removalTarget,
  spaceFor,
} from "../mods/github-prs/lib/repo.js";

import { containingWorktree } from "../mods/repo-navigator/paths.js";

test("the worktree highlight follows the deepest matching checkout", () => {
  const paths = ["/dev/repo/nested", "/dev/repo"];
  assert.equal(containingWorktree("/dev/repo/nested/src", paths), paths[0]);
  assert.equal(containingWorktree("/dev/repo", paths), paths[1]);
  assert.equal(containingWorktree("/dev/repo-old", paths), null);
  assert.equal(containingWorktree("/Dev/repo", paths), null);
  assert.equal(containingWorktree(null, paths), null);
  assert.equal(containingWorktree("D:\\dev\\repo/src", ["D:/dev/repo"]), "D:/dev/repo");
  assert.equal(containingWorktree("\\\\host\\share\\repo", ["//host/share"]), "//host/share");
});

assert.equal(folderName("/work/a\\b"), "a\\b");

for (const mod of ["github-prs/lib", "repo-navigator", "sidebar-prs-cleanup", "sidebar-prs-menu"]) {
  const { samePath } = await import(`../mods/${mod}/paths.js`);
  test(`${mod}: compare checkout paths without changing their spelling`, () => {
    assert(samePath("D:\\Dev\\One Repo\\", "d:/dev/One Repo"));
    assert(!samePath("/Dev/a\\b", "/Dev/a/b", "unix-host"));
  });
}

for (const mod of ["github-prs/lib", "repo-navigator", "sidebar-prs-cleanup"]) {
  const { inside } = await import(`../mods/${mod}/paths.js`);
  const { checkoutResolver } = await import(`../mods/${mod}/checkout-id.js`);
  const { checkoutUsage } = await import(`../mods/${mod}/checkout-usage.js`);
  test(`${mod}: checkout boundaries`, () => {
    assert(inside("D:/Dev/One Repo", "D:\\"));
    assert(inside("\\\\Server\\Share\\repo\\sub", "//server/share/Repo/"));
    assert(!inside("D:/Dev/Repo-old", "D:/dev/repo"));
    assert(!inside("D:/Dev/Repo", ""));
    assert(!inside(null, "/"));
    assert(inside("/Dev/src", "/"));
    assert(!inside("//Dev/src", "//dev", "unix-host"));
    assert(!inside("/Dev/src", "/dev"));
  });
  test(`${mod}: a missing space folder does not hide a visiting pane`, async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "stale space ")));
    t.after(() => rm(root, { force: true, recursive: true }));
    const missing = join(root, "gone");
    const target = join(root, "target");
    const spaces = [{ folder: missing, tabs: [{ id: "tab" }] }];
    const usage = (cwd) =>
      checkoutUsage(target, spaces, [{ tab: "tab", terminal: "term", cwd }], checkoutResolver(exec));
    assert.deepEqual(await usage(missing), { linked: [], inUse: false, unknown: false });
    assert.equal((await usage(target)).inUse, true);
    assert.equal((await usage(null)).unknown, true);
  });
  test(`${mod}: a visiting local pane blocks cleanup`, async () => {
    const spaces = [
      { id: "s1", name: "repo", folder: "D:\\DEV\\Repo\\", tabs: [] },
      { id: "s2", folder: "D:/elsewhere", tabs: [{ id: "t" }] },
      { id: "s3", folder: "D:/elsewhere", tabs: [{ id: "remote" }], machine: "remote" },
    ];
    const visiting = { tab: "t", cwd: "D:\\Dev\\Repo\\src" };
    const remote = { tab: "remote", cwd: visiting.cwd };
    const resolver = checkoutResolver((_program, _args, { cwd }) => {
      if (/repo(?:[\\\\/]|$)/i.test(cwd))
        return { code: 0, stdout: "D:/Dev/Repo\nD:/git/worktrees/repo\n\n" };
      return { code: 128, stderr: "not a git repository" };
    });
    const usage = (panes) => checkoutUsage("D:/Dev/Repo", spaces, panes, resolver);
    assert.deepEqual(await usage([visiting, remote]), {
      linked: [{ id: "s1", name: "repo" }],
      inUse: true,
      unknown: false,
    });
    assert.equal((await usage([remote, { ...visiting, cwd: "D:/Dev/Repo-old" }])).inUse, false);
    assert.deepEqual(localPanes(spaces, [visiting, remote]), [visiting]);
  });
}

test("checkout identity distinguishes case-only siblings and fails closed on unknown", async () => {
  const { checkoutResolver } = await import("../mods/github-prs/lib/checkout-id.js");
  const paths = ["D:/dev/Repo", "D:/dev/repo"];
  const resolver = checkoutResolver((_program, _args, { cwd }) => {
    if (cwd === "D:/dev/Repo/src")
      return { code: 0, stdout: paths[0] + "\nD:/git/worktrees/Upper\nsrc/\n" };
    if (cwd === "D:/dev/repo")
      return { code: 0, stdout: paths[1] + "\nD:/git/worktrees/Lower\n\n" };
    if (cwd === "D:/dev/Repo")
      return { code: 0, stdout: paths[0] + "\nD:/git/worktrees/Upper\n\n" };
    if (cwd === "/Users/me/repo")
      return { code: 0, stdout: "/Users/me/Repo\n/Users/me/Repo/.git\n\n" };
    return { code: 1, stderr: "Access denied" };
  });
  const spaces = [
    { id: "lower", folder: paths[1] },
    { id: "upper", folder: paths[0] },
  ];
  assert.equal((await spaceFor(paths[0], paths, spaces, [], resolver)).id, "upper");
  assert.equal(await resolver.resolve("D:/dev/Repo/src", paths), paths[0]);
  assert.equal(await resolver.resolve("D:/dev/Repo/src", paths, true), null);
  assert.equal(await resolver.contains(paths[1], paths[0]), false);
  assert.equal(await resolver.contains("/Users/me/repo", "/Users/me/Repo"), true);
  assert.equal(await resolver.contains("D:/unknown", paths[0]), undefined);
  assert.deepEqual(
    await removalTarget(paths[0], [{ id: "?", folder: "D:/unknown" }], [], resolver),
    { blocked: true },
  );
});

test("relative paths keep the spelling Git expects", () => {
  assert.equal(relativeToFolder("c:\\REPO\\src\\Index.JS", "C:/Repo"), "src/Index.JS");
  assert.equal(relativeToFolder("//Host/Share/Src", "\\\\HOST\\SHARE\\"), "Src");
  assert.equal(relativeToFolder("//Host/Share/Src", "\\\\HOST\\SHARE", "windows-host"), "Src");
  assert.equal(relativeToFolder("/work/a\\b", "/"), "work/a\\b");
  assert.equal(relativeToFolder("/repo", "/repo/"), "");
  assert.equal(relativeToFolder("/repo-old/src", "/repo"), null);
});

test("removal stays on the selected checkout after its terminal changes directory", async () => {
  const { checkoutResolver } = await import("../mods/github-prs/lib/checkout-id.js");
  const resolver = checkoutResolver((_, __, { cwd }) => ({
    code: 0,
    stdout: `${cwd}\n${cwd}/.git\n\n`,
  }));
  const space = { id: "s1", folder: "/work/a", tabs: [{ id: "t1" }] };
  const away = { tab: "t1", cwd: "/work/b" };
  assert.deepEqual(await removalTarget("/work/a", [space], [away], resolver), {
    dialog: { action: "remove", space: "s1", folder: "/work/a" },
  });
  assert.deepEqual(await removalTarget("/work/b", [space], [away], resolver), { blocked: true });
  assert.deepEqual(await removalTarget("/work/c", [space], [away], resolver), { dialog: null });
});

test("Windows with WSL probes and searches the distribution's filesystem", async () => {
  const root = "/home/me/repos";
  const calls = [];
  const exec = (program, args, options) => {
    calls.push({ program, args, options });
    return { code: 0, stdout: program === "find" ? "./project/.git\0" : "", stderr: "" };
  };
  for (const mod of ["github-prs/lib", "repo-navigator"]) {
    const { directoryState } = await import(`../mods/${mod}/directory.js`);
    assert.equal(await directoryState(root, exec, "Ubuntu", "win32"), "present");
    assert.deepEqual(calls.pop(), {
      program: "env",
      args: ["LC_ALL=C", "git", "-C", root, "--version"],
      options: undefined,
    });
  }
  assert.deepEqual(await rootCandidates(root, exec, "Ubuntu", "win32"), [root + "/project"]);
  const search = calls.pop();
  assert.equal(search.program, "find");
  assert.equal(search.options.cwd, root);
});

function exec(program, args, options) {
  const r = spawnSync(program, args, { ...options, encoding: "utf8" });
  if (r.error) throw r.error;
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

test("probe real folders and discover a main checkout from a linked checkout", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "worktree checks ' ")));
  t.after(() => rm(root, { force: true, recursive: true }));
  const main = join(root, "Team", "répo");
  const file = join(root, "not a directory");
  await mkdir(main, { recursive: true });
  await writeFile(file, "");
  for (const mod of ["github-prs/lib", "repo-navigator"]) {
    const { directoryState } = await import(`../mods/${mod}/directory.js`);
    assert.equal(await directoryState(main, exec), "present"); // Not a repository yet.
    assert.equal(await directoryState(join(root, "missing"), exec), "missing");
    assert.equal(await directoryState(file, exec), "missing");
    assert.equal(
      await directoryState(main, () => {
        throw Error("cannot launch");
      }),
      "unknown",
    );
    assert.equal(
      await directoryState(main, () => ({ code: 2, stderr: "Access denied" })),
      "unknown",
    );
  }
  const git = (cwd, args) => {
    const r = exec("git", args, { cwd });
    assert.equal(r.code, 0, r.stderr);
    return { ok: true, out: r.stdout.trimEnd() };
  };
  git(main, ["init", "-q"]);
  git(main, [
    "-c",
    "user.name=Test",
    "-c",
    "user.email=t@example.org",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "root",
    "--allow-empty",
  ]);
  git(main, ["remote", "add", "origin", "https://github.com/acme/repo.git"]);
  const linked = join(root, "linked checkout");
  git(main, ["worktree", "add", "--detach", linked]);
  const { samePath } = await import("../mods/github-prs/lib/paths.js");
  const found = await rootCandidates(root, exec);
  assert(
    found.some((path) => samePath(path, main)),
    JSON.stringify(found),
  );
  assert(samePath(await mainCheckout(linked, "Acme/Repo", git, new Set()), main));
  const alias = join(root, "linked alias");
  await symlink(linked, alias, process.platform === "win32" ? "junction" : "dir");
  const trees = parseWorktrees(git(main, ["worktree", "list", "--porcelain", "-z"]).out);
  assert(trees.some(({ path }) => samePath(path, linked)));
  const { checkoutResolver } = await import("../mods/github-prs/lib/checkout-id.js");
  const resolver = checkoutResolver(exec);
  assert(
    samePath(
      await resolver.resolve(
        alias,
        trees.map((t) => t.path),
        true,
      ),
      linked,
    ),
  );
  assert.equal(await resolver.contains(alias, linked), true);
  const differentCase = join(root, "LINKED CHECKOUT");
  if (
    await access(differentCase).then(
      () => true,
      () => false,
    )
  )
    assert.equal(await resolver.contains(differentCase, linked), true);
  assert.equal(await resolver.contains(main, linked), false);
  assert.equal(
    (
      await spaceFor(
        linked,
        trees.map((t) => t.path),
        [{ id: "local", folder: linked }],
        [],
        resolver,
      )
    ).id,
    "local",
  );
});
