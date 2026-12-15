import { directoryState } from "./directory.js";
import { exactPath } from "./paths.js";

const fold = (s) => s.normalize("NFC").toLowerCase();
const under = (p, root) => p === root || p.startsWith(root.endsWith("/") ? root : root + "/");

// Scope this cache to one scan or action. Never reuse an earlier removal check.
export function checkoutResolver(exec, wsl) {
  const cache = new Map();
  async function probe(folder) {
    try {
      const r = await exec(
        "git",
        ["rev-parse", "--show-toplevel", "--absolute-git-dir", "--show-prefix"],
        { cwd: folder },
      );
      if (r.code !== 0) return /not a git repository/i.test(r.stderr) ? null : undefined;
      const fields = r.stdout.replace(/\r?\n$/, "").split(/\r?\n/);
      if (fields.length !== 3 || !fields[0] || !fields[1]) return undefined;
      return { root: exactPath(fields[0]), admin: exactPath(fields[1]), atRoot: fields[2] === "" };
    } catch {
      return undefined;
    }
  }
  function identity(folder) {
    const key = exactPath(folder);
    if (!cache.has(key)) cache.set(key, probe(folder));
    return cache.get(key);
  }

  // null: not a candidate. undefined: cannot establish identity.
  async function resolve(folder, paths, rootOnly = false) {
    if (!folder || !paths.length) return null;
    const exact = (key) => paths.find((p) => exactPath(p) === key);
    const direct = exact(exactPath(folder));
    if (direct && !rootOnly) return direct;
    const from = await identity(folder);
    if (!from) return from;
    if (rootOnly && !from.atRoot) return null;
    const reported = exact(from.root);
    if (direct && reported && direct !== reported) return undefined;
    if (reported) return reported;

    let match = null;
    let uncertain = false;
    for (const path of paths) {
      const to = await identity(path);
      if (!to || !to.atRoot) {
        uncertain = true;
        continue;
      }
      if (from.admin === to.admin) {
        if (match !== null) return undefined;
        match = path;
      } else if (fold(from.admin) === fold(to.admin)) uncertain = true;
    }
    return uncertain ? undefined : match;
  }

  // Cleanup also covers nested repos physically under the removed folder.
  async function contains(folder, target) {
    if (!folder) return undefined;
    const dir = exactPath(folder),
      root = exactPath(target);
    if (!dir.split("/").includes("..")) {
      if (under(dir, root)) return true;
      if (under(fold(dir), fold(root))) {
        const ancestor = dir.split("/").slice(0, root.split("/").length).join("/");
        folder = ancestor;
      }
    }
    const from = await identity(folder);
    // A space or pane can outlive its folder. A failed Git probe alone
    // cannot distinguish a missing folder from an unreadable checkout.
    if (from === undefined)
      return (await directoryState(folder, exec, wsl)) === "missing" ? false : undefined;
    if (from && under(from.root, root)) return true;
    const match = await resolve(folder, [target]);
    return match === undefined ? undefined : match !== null;
  }
  return { resolve, contains, identity };
}
