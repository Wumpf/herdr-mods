// Herdr's exec cannot set GIT_INDEX_FILE. Run this fixed alias through Git's own
// shell on the checkout machine. Only the private index receives `git add`.
const snapshotAlias = `alias.reviewer-snapshot=!f() (
  set -eu
  index=$(git rev-parse --path-format=absolute --git-path index)
  dir=$(mktemp -d "$(dirname "$index")/reviewer-index.XXXXXX")
  trap 'rm -rf "$dir"' EXIT
  if test -f "$index"; then cp "$index" "$dir/index"; fi
  export GIT_INDEX_FILE="$dir/index"
  unresolved=$(git ls-files --unmerged)
  if test -n "$unresolved"; then echo 'Resolve existing index conflicts first' >&2; exit 1; fi
  git add -A -- .
  tree=$(git write-tree)
  # Stable metadata gives the same preview commit for the same HEAD and contents.
  export GIT_AUTHOR_DATE='2000-01-01T00:00:00Z' GIT_COMMITTER_DATE='2000-01-01T00:00:00Z'
  git -c user.name=Reviewer -c user.email=reviewer@localhost commit-tree "$tree" -p "$1" -m 'Merge preview'
); f`;

export async function previewTip(git, head) {
  const status = await git(["status", "--porcelain=v1", "-z", "--untracked-files=normal"]);
  if (status.code !== 0) throw new Error(status.stderr);
  if (!status.stdout) return head;
  const tip = await git([
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    snapshotAlias,
    "reviewer-snapshot",
    head,
  ]);
  if (tip.code !== 0) throw new Error(tip.stderr.trim() || "Cannot snapshot the working tree");
  return tip.stdout.trim();
}

// Both inputs are resolved commit IDs. merge-tree writes Git objects but does not
// touch the index, worktree, or refs, even when the merge has conflicts.
export async function mergePreview(git, target, head) {
  const result = await git([
    "merge-tree",
    "--write-tree",
    "--name-only",
    "--no-messages",
    "-z",
    target,
    head,
  ]);
  const [tree, ...paths] = result.stdout.split("\0");
  if ((result.code !== 0 && result.code !== 1) || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(tree)) {
    throw new Error(result.stderr.trim() || "Merge preview requires git merge-tree --write-tree");
  }
  return { tree, conflicted: result.code === 1, paths: paths.filter(Boolean) };
}
