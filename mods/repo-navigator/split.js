const recordsKey = "one-sidebar.splits";
export const requestKey = "one-sidebar.move";

export function movePlan(request, spaces, panes, records) {
  const ids = request.split ? [request.split] : request.ids;
  const space = spaces.find(
    (s) => ids?.length && ids.every((id) => s.tabs.some((t) => t.id === id)),
  );
  if (!space) throw Error("The selected tabs have moved.");
  const groups = space.tabs
    .filter((t) => ids.includes(t.id))
    .map((t) => ({
      name: t.name,
      terminals: panes.filter((p) => p.tab === t.id && p.terminal).map((p) => p.terminal),
    }))
    .filter((g) => g.terminals.length);
  const terminals = groups.flatMap((g) => g.terminals);
  const key = [...terminals].sort().join(",");
  if (!request.split) return { space: space.id, groups, terminals, key, separate: false };
  const saved = records[key] ?? records[request.split] ?? [];
  const known = new Set(saved.flatMap((g) => g.terminals));
  const parts = [
    ...saved.map((g) => ({
      name: g.name,
      terminals: g.terminals.filter((t) => terminals.includes(t)),
    })),
    ...terminals.filter((t) => !known.has(t)).map((t) => ({ name: "", terminals: [t] })),
  ].filter((g) => g.terminals.length);
  return { space: space.id, groups: parts, terminals, key, separate: true };
}

export async function moveTabs(request, { spaces, panes, run, shared, setShared, sleep }) {
  const plan = movePlan(request, spaces(), panes(), shared(recordsKey) ?? {});
  const pane = (terminal) => panes().find((p) => p.terminal === terminal);
  const parked = new Set();
  async function wait(test, action) {
    const end = Date.now() + 15000;
    while (!test()) {
      if (Date.now() >= end) throw Error("Timed out waiting to " + action);
      await sleep(75);
    }
  }
  async function select() {
    const active = () => spaces().some((s) => s.id === plan.space && s.active);
    if (!active()) {
      run("space.select", { id: plan.space });
      await wait(active, "select the space");
    }
  }
  async function gather(terminals) {
    let previous;
    for (const terminal of terminals) {
      const current = pane(terminal);
      if (
        !current ||
        !spaces()
          .find((s) => s.id === plan.space)
          ?.tabs.some((t) => t.id === current.tab)
      )
        throw Error("A selected terminal has moved.");
      run("terminal.park", { terminal });
      parked.add(terminal);
      await wait(() => !pane(terminal), "park " + terminal);
      await select();
      if (previous) {
        const target = pane(previous);
        if (!target) throw Error("The split target has moved.");
        run("pane.focus", { pane: target.pane });
        await wait(() => pane(previous)?.focused, "focus the split target");
      }
      run("terminal.keep", { terminal, ...(previous && { place: "right" }) });
      await wait(() => pane(terminal), "show " + terminal);
      parked.delete(terminal);
      if (previous && pane(terminal).tab !== pane(previous)?.tab)
        throw Error("The split target changed.");
      previous = terminal;
    }
    return pane(terminals[0])?.tab;
  }
  try {
    if (plan.terminals.length >= 2) {
      await select();
      const groups = plan.separate
        ? plan.groups
        : [{ name: plan.groups.map((g) => g.name).join(" | "), terminals: plan.terminals }];
      let first;
      for (const group of groups) {
        const id = await gather(group.terminals);
        if (group.name) run("tab.rename", { id, name: group.name });
        first ??= id;
      }
      run("tab.select", { id: first });
    } else if (plan.separate && plan.groups[0]?.name) {
      run("tab.rename", { id: request.split, name: plan.groups[0].name });
    }
  } catch (error) {
    for (const terminal of parked) {
      if (pane(terminal)) continue;
      try {
        await select();
        run("terminal.keep", { terminal });
        await wait(() => pane(terminal), "recover " + terminal);
        const name = plan.groups.find((g) => g.terminals.includes(terminal))?.name;
        if (name) run("tab.rename", { id: pane(terminal).tab, name });
      } catch (recovery) {
        throw Error(`${error}. Could not restore ${terminal}: ${recovery}`);
      }
    }
    throw error;
  }
  const records = { ...(shared(recordsKey) ?? {}) };
  if (plan.separate) {
    delete records[plan.key];
    delete records[request.split];
  } else if (plan.terminals.length >= 2) records[plan.key] = plan.groups;
  setShared(recordsKey, records);
}
