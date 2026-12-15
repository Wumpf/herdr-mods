import { exec, settings, spaces, panes, terminals, run, shared, setShared } from "herdr";

import { checkoutUsage } from "./checkout-usage.js";
import { checkoutResolver } from "./checkout-id.js";
import { exactPath } from "./paths.js";

async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return {
    ok: r.code === 0,
    out: (r.stdout ?? "").trim(),
    err: (r.stderr ?? r.stdout ?? "").trim(),
  };
}

// The submodule repos git keeps for a checkout (nested ones too, checked out
// or not): { name, dir, pinned }. `config` is the args that read its
// .gitmodules; `pinned` is the commit its parent records ("" if none).
async function modules(gitDir, config, on, out = [], parent = "") {
  const keys = await git(
    gitDir,
    ["--git-dir", gitDir, "config", ...config, "-z", "--get-regexp", "^submodule\\..*\\.path$"],
    on,
  );
  if (!keys.ok) return out; // no .gitmodules, or no submodules in it
  // -z: "key\nvalue" records ended by NUL, so names and paths may hold spaces.
  for (const record of keys.out.split("\0").filter(Boolean)) {
    const at = record.indexOf("\n");
    const name = record.slice("submodule.".length, at - ".path".length);
    const dir = `${gitDir}/modules/${name}`;
    if (!(await git(gitDir, ["--git-dir", dir, "rev-parse", "--git-dir"], on)).ok) continue; // never checked out
    const pinned = await git(
      gitDir,
      ["--git-dir", gitDir, "rev-parse", `HEAD:${record.slice(at + 1)}`],
      on,
    );
    // Names are only unique within their parent: nested ones carry its name.
    out.push({ name: parent + name, dir, pinned: pinned.ok ? pinned.out : "" });
    if ((await git(gitDir, ["--git-dir", dir, "cat-file", "-e", "HEAD:.gitmodules"], on)).ok)
      await modules(dir, ["--blob", "HEAD:.gitmodules"], on, out, `${parent + name}/`);
  }
  return out;
}

// The worktree's submodules, and the names of those with commits that exist
// nowhere else: not on a remote, and not the commit the parent pins (git
// fetches that by hash, so it is often on no remote branch here).
async function submodules(top, on) {
  const gitDir = await git(top, ["rev-parse", "--absolute-git-dir"], on);
  if (!gitDir.ok) throw new Error(gitDir.err || "git rev-parse failed.");
  const mods = await modules(gitDir.out, ["--file", `${top}/.gitmodules`], on);
  const unpushed = [];
  for (const m of mods) {
    const local = await git(
      gitDir.out,
      [
        "--git-dir",
        m.dir,
        "rev-list",
        "-n1",
        "--all",
        "--not",
        "--remotes",
        ...(m.pinned ? [m.pinned] : []),
      ],
      on,
    );
    if (!local.ok) throw new Error(local.err || `Couldn't check submodule ${m.name}.`);
    if (local.out) unpushed.push(m.name);
  }
  return { mods, unpushed };
}

export async function pullRequest(tree) {
  const r = await exec("gh", ["pr", "view", "--json", "id,number,state,headRefName,headRefOid"], {
    cwd: tree.path,
  });
  if (r.code && /no pull requests found for branch/i.test(r.stderr)) return null;
  if (r.code) throw Error(r.stderr.trim() || "GitHub lookup failed");
  const pr = JSON.parse(r.stdout);
  return pr.id && pr.headRefName === tree.branch && ["MERGED", "CLOSED"].includes(pr.state)
    ? pr
    : null;
}

export async function inspect(tree, pr) {
  const git = async (...args) => {
    const r = await exec("git", args, { cwd: tree.path });
    if (r.code) throw Error(r.stderr.trim() || `Cannot check ${args[0]}`);
    return r.stdout;
  };
  if ((await git("rev-parse", "--show-prefix")).replace(/\r?\n$/, "") !== "")
    throw Error("The selected directory is no longer a worktree root.");
  const ref = (await git("rev-parse", "--abbrev-ref", "HEAD")).trim();
  if (ref !== (tree.branch === "(detached)" ? "HEAD" : tree.branch))
    throw Error("Checkout branch changed");
  const head = (await git("rev-parse", "HEAD")).trim();
  const groups = { Staged: [], Unstaged: [], Untracked: [], Ignored: [] };
  const status = await git(
    "status",
    "--porcelain=v1",
    "--no-renames",
    "--ignore-submodules=none",
    "--untracked-files=normal",
    "--ignored=matching",
  );
  for (const line of status.split("\n").filter(Boolean)) {
    const path = line.slice(3);
    if (line.startsWith("!! ")) groups.Ignored.push(path);
    else if (line.startsWith("?? ")) groups.Untracked.push(path);
    else {
      if (line[0] !== " ") groups.Staged.push(path);
      if (line[1] !== " ") groups.Unstaged.push(path);
    }
  }
  const { linked, inUse, unknown } = await checkoutUsage(
    tree.path,
    spaces(),
    panes(),
    checkoutResolver(exec, settings()?.wsl),
  );
  let commits = "",
    extra = false;
  if (!pr)
    commits =
      ref === "HEAD"
        ? `Detached HEAD: keep a branch at ${head.slice(0, 12)} if you need this commit.`
        : `The branch ${tree.branch} stays.`;
  else if (pr.state === "CLOSED")
    commits = "Closed without merging. Commits stay on the local branch.";
  else {
    // Compare to the PR tip, not the base: squash merges have different commit IDs.
    try {
      if (!/^[0-9a-f]{40,64}$/.test(pr.headRefOid)) throw Error();
      const n = (await git("rev-list", "--count", `${pr.headRefOid}..${head}`)).trim();
      if (!/^\d+$/.test(n)) throw Error();
      extra = n !== "0";
      commits = extra
        ? `${n} local commit${n === "1" ? "" : "s"} outside the merged PR. Kept on ${tree.branch}.`
        : "No commits beyond the merged PR.";
    } catch {
      extra = true;
      commits = "Could not compare commits with the merged PR. The local branch is kept.";
    }
  }
  const { mods, unpushed } = await submodules(tree.path);
  const dirty = groups.Staged.length || groups.Unstaged.length || groups.Untracked.length;
  const blocked = unknown
    ? "Cannot verify which checkout a local space or terminal uses."
    : inUse
      ? "Another Herdr space uses this checkout."
      : pr && dirty
        ? "Commit, stash, or move the listed work before removing."
        : "";
  const review = !!(
    dirty ||
    groups.Ignored.length ||
    extra ||
    linked.length ||
    pr?.state === "CLOSED" ||
    mods.length
  );
  return {
    head,
    force: !!(mods.length || (!pr && dirty)),
    unpushed,
    groups,
    commits,
    linked,
    blocked,
    review,
  };
}

export const queueKey = "worktree.removalQueue";
export const queue = () => shared(queueKey) ?? [];
export function enqueue(jobs) {
  const waiting = queue();
  setShared(queueKey, [
    ...waiting,
    ...jobs.filter((j) => !waiting.some((w) => exactPath(w.tree.path) === exactPath(j.tree.path))),
  ]);
}

export async function remove(job, cx) {
  const { tree, repo, pr, check } = job;
  const r = await exec("git", ["--git-dir", repo, "worktree", "list", "--porcelain", "-z"]);
  const records = r.stdout.split("\0\0").map((entry) => entry.split("\0"));
  const paths = records
    .filter(([field]) => field.startsWith("worktree "))
    .map(([field]) => field.slice(9));
  const path = await checkoutResolver(exec).resolve(tree.path, paths, true);
  const record = records.find(([field]) => field === "worktree " + path);
  if (
    r.code ||
    !path ||
    !record ||
    record === records[0] ||
    record.some((f) => /^locked(?: |$)/.test(f))
  )
    throw Error("Worktree moved, ambiguous, or locked.");
  if (pr) {
    const current = await pullRequest(tree);
    if (!current || ["id", "state", "headRefOid"].some((k) => pr[k] !== current[k]))
      throw Error("PR changed. Review it again.");
  }
  const verifiedTree = { ...tree, path };
  const common = await git(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!common.ok || exactPath(common.out) !== exactPath(repo))
    throw Error("Worktree repository changed. Worktree kept.");
  const fresh = await inspect(verifiedTree, pr);
  // Shared state can reorder object keys. Compare values, not insertion order.
  const keys = [
    ...new Set([...Object.keys(fresh), ...Object.keys(fresh.groups), "id", "name"]),
  ].sort();
  if (fresh.blocked || JSON.stringify(fresh, keys) !== JSON.stringify(check, keys))
    throw Error("Worktree changed. Review it again.");
  if (check.linked.length) {
    const ids = new Set(check.linked.map((s) => s.id));
    const tabs = new Set(
      spaces()
        .filter((s) => ids.has(s.id))
        .flatMap((s) => s.tabs.map((t) => t.id)),
    );
    const stopping = new Set(
      panes()
        .filter((p) => tabs.has(p.tab))
        .map((p) => p.terminal),
    );
    for (const id of ids) run("space.close", { id, confirmed: true });
    const deadline = Date.now() + 10000;
    while (
      spaces().some((s) => ids.has(s.id)) ||
      terminals().some((t) => stopping.has(t.address) && t.state === "live")
    ) {
      if (Date.now() >= deadline) throw Error("The space is still running. Worktree kept.");
      await cx.sleep(50);
    }
    const stopped = await inspect(verifiedTree, pr);
    if (
      JSON.stringify(stopped, keys) !==
      JSON.stringify({ ...check, linked: [], review: stopped.review }, keys)
    )
      throw Error("Worktree changed while the space closed. Review it again.");
  }
  const result = await exec(
    "git",
    [
      "--git-dir",
      repo,
      "worktree",
      "remove",
      ...(check.force ? ["--force"] : []),
      "--",
      record[0].slice(9),
    ],
    { timeout: 600000 },
  );
  if (result.code !== 0) throw Error(result.stderr.trim() || "Git refused removal.");
}
