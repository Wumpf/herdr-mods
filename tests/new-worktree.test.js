import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addWorktree, planWorktree, describePlan } from "../mods/sidebar-prs-menu/worktree.js";

test("New worktree resolves branches before creating them", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "new-worktree-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, "upstream"),
    repo = join(root, "checkout");
  function git(cwd, args) {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }
  function checked(cwd, ...args) {
    const r = git(cwd, args);
    assert.equal(r.code, 0, r.stderr);
    return r.stdout.trim();
  }
  const commit = (cwd) =>
    checked(
      cwd,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--allow-empty",
      "-m",
      "test",
    );
  checked(root, "init", remote);
  commit(remote);
  checked(root, "clone", remote, repo);
  const branch = "natalya/icons-15px";
  checked(remote, "switch", "-c", branch);
  commit(remote);
  const runGit = (args) => git(repo, args);
  const preview = (name) => planWorktree(runGit, name);
  const add = async (name, path) => addWorktree(runGit, await preview(name), join(root, path));
  checked(repo, "remote", "add", "second", remote);
  await assert.rejects(add(branch, "ambiguous"), /Multiple|exists on origin, second/);
  checked(repo, "remote", "remove", "second");
  assert.equal(
    describePlan(await preview(branch)),
    `Create ${branch} from origin/${branch} and track it.`,
  );
  assert.equal(checked(repo, "branch", "-a", "--list", `*${branch}`), "");
  await add(branch, "tracked");
  await assert.rejects(preview(branch), /already checked out/);
  assert.equal(checked(repo, "rev-parse", branch), checked(remote, "rev-parse", "HEAD"));
  assert.equal(
    checked(join(root, "tracked"), "rev-parse", "--abbrev-ref", "@{u}"),
    `origin/${branch}`,
  );
  assert.equal((await preview("new/topic")).kind, "new");
  await add("new/topic", "new");
  assert.equal(checked(repo, "rev-parse", "new/topic"), checked(repo, "rev-parse", "HEAD"));
  checked(repo, "remote", "set-url", "origin", join(root, "unreachable"));
  checked(repo, "branch", "local");
  assert.match(describePlan(await preview("local")), /local branch local \(no upstream\)/);
  await add("local", "local");
  await assert.rejects(add("unknown", "unknown"));
  assert.equal(checked(repo, "branch", "--list", "unknown"), "");
});
