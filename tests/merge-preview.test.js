import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { mergePreview, previewTip } from "../mods/reviewer/merge-preview.js";

for (const conflict of [false, true]) {
  test(`preview a ${conflict ? "conflicted" : "clean"} merge without touching the checkout`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "merge-preview-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const run = (args) => {
      const { status: code, stdout, stderr } = spawnSync("git", args, { cwd, encoding: "utf8" });
      return { code, stdout, stderr };
    };
    const git = (...args) => {
      const r = run(args);
      assert.equal(r.code, 0, r.stderr);
      return r.stdout.trimEnd();
    };
    const write = (name, value) => writeFileSync(join(cwd, name), value + "\n");
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.org");
    git("config", "commit.gpgsign", "false");
    write("shared", "base");
    git("add", ".");
    git("commit", "-m", "base");
    git("switch", "-c", "upstream");
    write("shared", "upstream");
    git("commit", "-am", "upstream");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("switch", "-c", "topic", "main");
    const path = conflict ? "shared" : "feature";
    write(path, "feature");
    git("add", ".");
    git("commit", "-m", "feature");
    write(path, "staged");
    git("add", path);
    write(path, "unstaged");
    write("staged-only", "new");
    git("add", "staged-only");
    write("untracked", "included");
    write(".git/info/exclude", "ignored");
    write("ignored", "not included");
    const head = git("rev-parse", "HEAD");
    const target = git("rev-parse", "origin/main");
    const snapshot = () => [
      git("rev-parse", "HEAD"),
      git("status", "--porcelain"),
      git("diff"),
      git("diff", "--cached"),
    ];
    const before = snapshot();
    const tip = await previewTip(run, head);
    assert.equal(await previewTip(run, head), tip);
    const preview = await mergePreview(run, target, tip);
    assert.deepEqual(snapshot(), before);
    assert.equal(preview.conflicted, conflict);
    assert.deepEqual(preview.paths, conflict ? [path] : []);
    assert.deepEqual(
      git("diff", "--name-only", target, preview.tree).split("\n"),
      [path, "staged-only", "untracked"].sort(),
    );
    if (!conflict) {
      assert.equal(git("show", `${preview.tree}:shared`), "upstream");
      assert.equal(git("show", `${preview.tree}:feature`), "unstaged");
    }
  });
}
