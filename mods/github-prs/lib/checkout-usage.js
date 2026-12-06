import { inside } from "./paths.js";

export function checkoutUsage(path, spaces, panes) {
  const local = spaces.filter((s) => !s.machine);
  const linked = local.filter((s) => inside(s.folder, path)).map(({ id, name }) => ({ id, name }));
  const visitingTabs = new Set(
    local.filter((s) => !inside(s.folder, path)).flatMap((s) => (s.tabs ?? []).map((t) => t.id)),
  );
  const inUse = panes.some((p) => visitingTabs.has(p.tab) && inside(p.cwd, path));
  return { linked, inUse };
}
