export function inProgressAgents(agents, terminals) {
  const workingChildren = new Set();
  for (const terminal of terminals) {
    // Pi reports its background runs on the parent's terminal, not as separate terminals.
    const hasWorkingChild = Object.values(terminal.records ?? {}).some(
      (record) => record.app === "pi-subagents" && record.state === "working",
    );
    if (hasWorkingChild) workingChildren.add(terminal.address);
  }
  return agents.filter((agent) => agent.status === "working" || workingChildren.has(agent.address));
}
