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

const cargoCommands = new Map([
  ["b", "build"],
  ["build", "build"],
  ["c", "check"],
  ["check", "check"],
  ["t", "test"],
  ["test", "test"],
  ["clippy", "clippy"],
  ["nextest", "nextest"],
]);

const pixiValueOptions = new Set([
  "-e",
  "--environment",
  "-p",
  "--platform",
  "-m",
  "--manifest-path",
  "-w",
  "--workspace",
  "--color",
  "--config-file",
  "--auth-file",
  "--concurrent-downloads",
  "--concurrent-solves",
  "--pinning-strategy",
  "--pypi-keyring-provider",
  "--tls-root-certs",
]);

function pixiTitle(args) {
  let runningTask = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (pixiValueOptions.has(arg)) {
      i++;
      continue;
    }
    if (arg.startsWith("-")) continue;
    // Show a task name, never the full shell command or its arguments.
    if (runningTask) return /^[\w.:-]+$/.test(arg) ? "pixi run " + arg : "pixi run";
    if (arg === "shell" || arg === "s") return null;
    if (arg !== "run" && arg !== "r") return "pixi " + arg;
    runningTask = true;
  }
  return runningTask ? "pixi run" : "pixi";
}

function commandTitle(terminal) {
  if (terminal.state !== "live") return null;
  const foreground = terminal.foreground;
  const program = terminal.program;
  const processName =
    foreground?.name ?? (program?.key === "program" ? program.name : program?.key);
  const name = processName?.toLowerCase().replace(/\.exe$/, "");
  // A shell's launch arguments describe the shell, not its foreground command.
  const args = foreground?.argv?.slice(1) ?? [];
  if (name === "pixi") return pixiTitle(args);
  if (name === "cargo-nextest" || name === "cargo-clippy") return name.replace("-", " ");
  if (name !== "cargo") return null;

  if (!args.length) return "cargo";
  const command = args.find((arg) => !arg.startsWith("+") && !arg.startsWith("-"));
  const action = cargoCommands.get(command);
  return action ? "cargo " + action : null;
}

export function commandActivity(terminals, panes, spaces) {
  const titles = new Map();
  for (const terminal of terminals) {
    const title = commandTitle(terminal);
    if (title) titles.set(terminal.address, title);
  }
  if (!titles.size) return [];

  const spaceNames = new Map();
  for (const space of spaces)
    for (const tab of space.tabs ?? []) spaceNames.set(tab.id, space.name);

  const commands = [];
  for (const pane of panes) {
    const title = titles.get(pane.terminal);
    if (!title || pane.status || !spaceNames.has(pane.tab)) continue;
    const icon = title.startsWith("pixi") ? "mods/repo-navigator/pixi.svg" : "icons/cargo.svg";
    commands.push({
      address: pane.terminal,
      pane: pane.pane,
      pane_name: pane.name,
      title,
      space_name: spaceNames.get(pane.tab),
      focused: pane.focused,
      status: "working",
      program: { icon, tint: true },
      command: true,
    });
  }
  return commands;
}
