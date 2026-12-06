import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { githubClient, prArgs } from "../mods/github-prs/lib/github.js";
import { moveTabs } from "../mods/repo-navigator/split.js";

test("the active account calls gh directly and scopes all four PR searches", async () => {
  const cmd = githubClient((...args) => args, "win32");
  const args = prArgs("org/my-repo");
  const options = { cwd: "C:\\work trees" };
  assert.deepEqual(await cmd(args, "", options), ["gh", args, options]);
  assert.equal(args.filter((a) => a.includes("repo:org/my-repo ")).length, 4);
  assert(!prArgs("").some((a) => a.includes("repo:")));
  assert.throws(() => prArgs('org/repo"'));
});

test("a pinned gh account stays private and leaves the active login alone", async (t) => {
  if (spawnSync("gh", ["--version"]).status !== 0) return t.skip("gh unavailable");
  if (process.platform !== "win32" && spawnSync("/usr/bin/perl", ["-v"]).status !== 0)
    return t.skip("perl unavailable");
  const dir = await mkdtemp(join(tmpdir(), "gh account fixture "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hosts =
    "github.com:\n    user: first\n    users:\n        first:\n            oauth_token: fake-one\n        second:\n            oauth_token: fake-two\n    oauth_token: fake-one\n";
  await writeFile(join(dir, "hosts.yml"), hosts);
  const env = {
    ...process.env,
    GH_CONFIG_DIR: dir,
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_PROMPT_DISABLED: "1",
  };
  for (const key of ["GH_TOKEN", "GITHUB_TOKEN", "GH_HOST"]) delete env[key];
  const cmd = githubClient((program, args, opts) => {
    assert(!JSON.stringify(args).includes("fake-"));
    const r = spawnSync(program, args, { ...opts, env, encoding: "utf8" });
    if (r.error) throw r.error;
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }, process.platform);
  // Alias operations stay local. The argument contains spaces and shell metacharacters.
  const alias = "pr list --search title:one&two";
  const set = await cmd(["alias", "set", "fixture", alias], "second", { cwd: dir });
  assert.equal(set.code, 0, set.stderr);
  assert(!set.stdout.includes("fake-"));
  const refused = await cmd(["alias", "set", "unexpected", alias], "missing-account", { cwd: dir });
  assert.notEqual(refused.code, 0);
  const list = await cmd(["alias", "list"], "", { cwd: dir });
  assert(list.stdout.includes(alias), list.stdout);
  assert(!list.stdout.includes("unexpected"));
  assert.equal(await readFile(join(dir, "hosts.yml"), "utf8"), hosts);
});

function desktop(failRight = false) {
  const space = {
    id: "s",
    active: true,
    tabs: [
      { id: "a", name: "One" },
      { id: "b", name: "Two" },
    ],
  };
  let panes = space.tabs.map(({ id }) => ({ tab: id, terminal: id, pane: "pane-" + id }));
  let next = 0;
  const data = {};
  return {
    spaces: () => [space],
    panes: () => panes,
    shared: (k) => data[k],
    setShared: (k, v) => {
      data[k] = v;
    },
    sleep: () => {
      throw Error("Unexpected wait");
    },
    run(action, args) {
      if (action === "terminal.park") {
        panes = panes.filter((p) => p.terminal !== args.terminal);
        space.tabs = space.tabs.filter((t) => panes.some((p) => p.tab === t.id));
      } else if (action === "pane.focus") {
        panes.forEach((p) => {
          p.focused = p.pane === args.pane;
        });
      } else if (action === "terminal.keep") {
        if (failRight && args.place) throw Error("Split rejected");
        const tab = args.place ? panes.find((p) => p.focused).tab : "new-" + next++;
        if (!args.place) space.tabs.push({ id: tab, name: "" });
        panes.push({ tab, terminal: args.terminal, pane: "pane-" + args.terminal });
      } else if (action === "tab.rename") {
        space.tabs.find((t) => t.id === args.id).name = args.name;
      } else assert.equal(action, "tab.select");
    },
  };
}

test("split and separate round-trip terminal IDs and tab names", async () => {
  const host = desktop();
  await moveTabs({ ids: ["a", "b"] }, host);
  const [combined] = host.spaces()[0].tabs;
  assert.equal(combined.name, "One | Two");
  assert.equal(host.spaces()[0].tabs.length, 1);
  await moveTabs({ split: combined.id }, host);
  assert.deepEqual(
    host.spaces()[0].tabs.map((t) => t.name),
    ["One", "Two"],
  );
  assert.deepEqual(
    host
      .panes()
      .map((p) => p.terminal)
      .sort(),
    ["a", "b"],
  );
  assert.deepEqual(host.shared("one-sidebar.splits"), {});
});

test("a failed split restores its parked terminal", async () => {
  const host = desktop(true);
  await assert.rejects(moveTabs({ ids: ["a", "b"] }, host), /Split rejected/);
  assert.deepEqual(
    host
      .panes()
      .map((p) => p.terminal)
      .sort(),
    ["a", "b"],
  );
  assert.equal(host.shared("one-sidebar.splits"), undefined);
});
