import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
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
  test(`${mod}: a visiting local pane blocks cleanup`, () => {
    const spaces = [
      { id: "s1", name: "repo", folder: "D:\\DEV\\Repo\\", tabs: [] },
      { id: "s2", folder: "D:/elsewhere", tabs: [{ id: "t" }] },
      { id: "s3", folder: "D:/elsewhere", tabs: [{ id: "remote" }], machine: "remote" },
    ];
    const visiting = { tab: "t", cwd: "D:\\Dev\\Repo\\src" };
    const remote = { tab: "remote", cwd: visiting.cwd };
    const usage = (panes) => checkoutUsage("D:/Dev/Repo", spaces, panes);
    assert.deepEqual(usage([visiting, remote]), {
      linked: [{ id: "s1", name: "repo" }],
      inUse: true,
    });
    assert.equal(usage([remote, { ...visiting, cwd: "D:/Dev/Repo-old" }]).inUse, false);
    assert.deepEqual(localPanes(spaces, [visiting, remote]), [visiting]);
  });
}

test("relative paths keep the spelling Git expects", () => {
  assert.equal(relativeToFolder("c:\\REPO\\src\\Index.JS", "C:/Repo"), "src/Index.JS");
  assert.equal(relativeToFolder("//Host/Share/Src", "\\\\HOST\\SHARE\\"), "Src");
  assert.equal(relativeToFolder("//Host/Share/Src", "\\\\HOST\\SHARE", "windows-host"), "Src");
  assert.equal(relativeToFolder("/work/a\\b", "/"), "work/a\\b");
  assert.equal(relativeToFolder("/repo", "/repo/"), "");
  assert.equal(relativeToFolder("/repo-old/src", "/repo"), null);
});

test("removal stays on the selected checkout after its terminal changes directory", () => {
  const space = { id: "s1", folder: "/work/a", tabs: [{ id: "t1" }] };
  const away = { tab: "t1", cwd: "/work/b" };
  assert.deepEqual(removalTarget("/work/a", [space], [away]), {
    dialog: { action: "remove", space: "s1", folder: "/work/a" },
  });
  assert.deepEqual(removalTarget("/work/b", [space], [away]), { blocked: true });
  assert.deepEqual(removalTarget("/work/c", [space], [away]), { dialog: null });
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
  const trees = parseWorktrees(git(main, ["worktree", "list", "--porcelain", "-z"]).out);
  assert(trees.some(({ path }) => samePath(path, linked)));
  assert.equal(
    spaceFor(
      linked,
      trees.map((t) => t.path),
      [{ id: "local", folder: linked }],
      [],
    ).id,
    "local",
  );
});
