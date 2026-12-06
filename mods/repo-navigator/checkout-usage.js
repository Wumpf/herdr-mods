export async function checkoutUsage(path, spaces, panes, resolver) {
  const linked = [];
  let inUse = false,
    unknown = false;
  for (const space of spaces) {
    if (space.machine) continue;
    const contains = space.folder ? await resolver.contains(space.folder, path) : false;
    if (contains === true) {
      linked.push({ id: space.id, name: space.name });
      continue;
    }
    if (contains === undefined) unknown = true;
    const tabs = new Set((space.tabs ?? []).map((t) => t.id));
    for (const p of panes) {
      if (!tabs.has(p.tab) || (!p.cwd && !p.terminal)) continue;
      const visiting = await resolver.contains(p.cwd, path);
      if (visiting === undefined) unknown = true;
      if (visiting === true) inUse = true;
    }
  }
  return { linked, inUse, unknown };
}
