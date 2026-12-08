import { exactPath, folderName } from "./paths.js";

export function repositoryName(gitDir) {
  return folderName(folderName(gitDir) === ".git" ? gitDir.slice(0, -5) : gitDir).replace(
    /\.git$/,
    "",
  );
}

export function branchRows(worktrees) {
  return Array.from(worktrees, ([repo, trees]) =>
    trees
      .filter(({ branch }) => branch && branch !== "(detached)")
      .map(({ branch, path }) => ({ branch, path, repo: repositoryName(repo) })),
  )
    .flat()
    .sort(
      (a, b) =>
        a.branch.localeCompare(b.branch) ||
        a.repo.localeCompare(b.repo) ||
        a.path.localeCompare(b.path),
    );
}

export function worktreeMatcher(query) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return ({ branch, path }, repo) => {
    const label = `${branch} ${repo} ${path}`.toLowerCase();
    return terms.every((term) => label.includes(term));
  };
}

export function matchingBranches(rows, query, queuedPaths) {
  const matches = worktreeMatcher(query);
  const queued = new Set(queuedPaths.map((path) => exactPath(path)));
  return rows.filter((row) => !queued.has(exactPath(row.path)) && matches(row, row.repo));
}

export function worktreeTarget(path, current, cached) {
  if (cached && exactPath(current.get(cached.id)) === exactPath(cached.dir)) return cached.id;
  for (const [id, dir] of current) if (exactPath(dir) === exactPath(path)) return id;
  return null;
}
