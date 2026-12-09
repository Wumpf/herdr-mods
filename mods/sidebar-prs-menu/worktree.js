export async function gitOutput(git, args) {
  const result = await git(args);
  if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
  return result.stdout.trim();
}

export async function planWorktree(git, branch) {
  const checked = (args) => gitOutput(git, args);
  if ((await checked(["check-ref-format", "--branch", branch])) !== branch)
    throw new Error("Enter a literal branch name.");
  const local = `refs/heads/${branch}`;
  const refs = await checked([
    "for-each-ref",
    "--format=%(refname)%09%(upstream:short)%09%(worktreepath)",
    local,
  ]);
  for (const line of refs.split(/\r?\n/)) {
    const [ref, upstream, worktree] = line.split("\t");
    if (ref !== local) continue;
    if (worktree) throw new Error(`${branch} is already checked out in ${worktree}.`);
    return { kind: "local", branch, upstream };
  }

  // A new remote branch may not have a local remote-tracking ref yet.
  const remotes = (await checked(["remote"])).split(/\r?\n/).filter(Boolean);
  const matches = [];
  for (const remote of remotes) {
    const heads = await checked(["ls-remote", "--heads", "--", remote, local]);
    if (heads.split(/\r?\n/).some((line) => line.split("\t")[1] === local)) matches.push(remote);
  }
  if (matches.length > 1)
    throw new Error(`Branch exists on ${matches.join(", ")}. Choose an upstream with Git first.`);
  if (!matches.length) return { kind: "new", branch };
  return { kind: "track", branch, remote: matches[0] };
}

export function describePlan(plan) {
  if (plan.kind === "local")
    return `Use local branch ${plan.branch} (${plan.upstream ? `tracks ${plan.upstream}` : "no upstream"}).`;
  if (plan.kind === "track")
    return `Create ${plan.branch} from ${plan.remote}/${plan.branch} and track it.`;
  return `Create ${plan.branch} from this checkout’s HEAD, with no upstream.`;
}

export async function addWorktree(git, plan, path) {
  const { kind, branch, remote } = plan;
  const checked = (args) => gitOutput(git, args);
  if (kind === "local") return checked(["worktree", "add", "--", path, branch]);
  if (kind === "new")
    return checked(["worktree", "add", "--no-track", "-b", branch, "--", path, "HEAD"]);
  const upstream = `refs/remotes/${remote}/${branch}`;
  await checked(["fetch", "--no-tags", "--", remote, `+refs/heads/${branch}:${upstream}`]);
  return checked(["worktree", "add", "--track", "-b", branch, "--", path, upstream]);
}
