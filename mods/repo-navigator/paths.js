// Path syntax belongs to the checkout, not necessarily to the host running Herdr.
function windowsPath(path, machine) {
  return /^(?:[a-z]:[\\/]|\\\\)/i.test(path) || (!machine && path.startsWith("//"));
}

function spelling(path, windows) {
  if (!windows) return path.replace(/\/+$/, "") || "/";
  const value = path.replaceAll("\\", "/");
  const prefix = value.startsWith("//") ? "//" : "";
  const key = prefix + value.slice(prefix.length).replace(/\/+/g, "/").replace(/\/$/, "");
  return /^[a-z]:$/i.test(key) ? key + "/" : key;
}

// Keys are for comparison only. Keep the original path for display and Git.
export function exactPath(path, machine) {
  if (!path) return "";
  return spelling(path, windowsPath(path, machine));
}

export function pathKey(path, machine) {
  if (!path) return "";
  const windows = windowsPath(path, machine);
  const key = spelling(path, windows);
  return windows ? key.toLowerCase() : key;
}

export function samePath(left, right, machine) {
  return !!left && !!right && pathKey(left, machine) === pathKey(right, machine);
}

export function inside(path, folder, machine) {
  if (!path || !folder) return false;
  const windows = windowsPath(folder, machine);
  const parent = spelling(folder, windows);
  const child = spelling(path, windows);
  const root = windows ? parent.toLowerCase() : parent;
  const candidate = windows ? child.toLowerCase() : child;
  return candidate === root || candidate.startsWith(root.endsWith("/") ? root : root + "/");
}

export function containingWorktree(cwd, paths) {
  const dir = exactPath(cwd);
  let match = null;
  let length = 0;
  for (const path of paths) {
    const root = exactPath(path);
    if (root.length <= length) continue;
    if (dir === root || dir.startsWith(root.endsWith("/") ? root : root + "/")) {
      match = path;
      length = root.length;
    }
  }
  return match;
}

export function folderName(path, machine) {
  if (!path) return "";
  return (
    path
      .split(windowsPath(path, machine) ? /[\\/]/ : "/")
      .filter(Boolean)
      .pop() || ""
  );
}
