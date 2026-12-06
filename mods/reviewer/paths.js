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

// Return null outside the checkout, "" at its root, and preserve case for Git.
export function relativeToFolder(path, folder, machine) {
  if (!path || !folder) return null;
  const windows = windowsPath(folder, machine);
  const parent = spelling(folder, windows);
  const child = spelling(path, windows);
  const root = windows ? parent.toLowerCase() : parent;
  const candidate = windows ? child.toLowerCase() : child;
  if (candidate === root) return "";
  if (!candidate.startsWith(root.endsWith("/") ? root : root + "/")) return null;
  const depth = parent.replace(/\/$/, "").split("/").length;
  return child.split("/").slice(depth).join("/");
}
