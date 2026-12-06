import { nativeWindows } from "./directory.js";
import { exactPath } from "./paths.js";
import { slugFromRemote } from "./repo.js";

export function localPanes(spaces, panes) {
  const tabs = new Set(
    spaces.filter((s) => !s.machine).flatMap((s) => (s.tabs ?? []).map((t) => t.id)),
  );
  return panes.filter((p) => tabs.has(p.tab));
}

export async function mainCheckout(folder, slug, git, seen) {
  if (!folder || seen.has(exactPath(folder))) return null;
  seen.add(exactPath(folder));
  try {
    const origin = await git(folder, ["remote", "get-url", "origin"]);
    if (!origin.ok || slugFromRemote(origin.out) !== slug.toLowerCase()) return null;
    // Git lists the main checkout first, even when called from a linked one.
    const list = await git(folder, ["worktree", "list", "--porcelain", "-z"]);
    if (!list.ok) return null;
    const fields = list.out.split("\0\0")[0].split("\0");
    if (fields.includes("bare") || !fields[0].startsWith("worktree ")) return null;
    return fields[0].slice(9);
  } catch {
    return null;
  }
}

// Search the chosen root and two levels below it.
// Run in the selected folder: no user path is part of a command string.
export async function rootCandidates(root, exec, wsl, host) {
  const options = { cwd: root, timeout: 60000 };
  try {
    if (nativeWindows(wsl, host)) {
      const search = `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        function Visit($dir, $depth) {
          if ([IO.Directory]::Exists([IO.Path]::Combine($dir, '.git'))) { $dir }
          if ($depth -eq 2) { return }
          foreach ($child in (Get-ChildItem -LiteralPath $dir -Directory -Force -ErrorAction SilentlyContinue)) {
            if ($child.Name -ne '.git' -and -not ($child.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
              Visit $child.FullName ($depth + 1)
            }
          }
        }
        ConvertTo-Json -Compress -InputObject @(Visit (Get-Location).Path 0)`;
      const r = await exec(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", search],
        options,
      );
      return r.code === 0 ? JSON.parse(r.stdout) : [];
    }
    const r = await exec(
      "find",
      [".", "-maxdepth", "3", "-name", ".git", "-type", "d", "-prune", "-print0"],
      options,
    );
    // find can return accessible results as well as a permission error.
    return r.stdout
      .split("\0")
      .filter(Boolean)
      .map((gitDir) => root + gitDir.slice(1, -5));
  } catch {
    return [];
  }
}
