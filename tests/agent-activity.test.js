import assert from "node:assert/strict";
import test from "node:test";
import { commandActivity, inProgressAgents } from "../mods/repo-navigator/agent-activity.js";

const piRun = (state) => ({ app: "pi-subagents", state });

test("a finished parent stays in progress until its last working Pi child stops", () => {
  const parent = Object.freeze({ address: "t1", status: "done" });
  const remote = { address: "remote/t1", status: "idle" };
  const records = { first: piRun("working"), second: piRun("working") };
  const terminals = [{ address: "t1", records }];
  const inProgress = () => inProgressAgents([remote, parent], terminals);

  assert.deepEqual(inProgress(), [parent]);
  records.first = piRun("done");
  assert.deepEqual(inProgress(), [parent]);
  delete records.second;
  assert.deepEqual(inProgress(), []);
});

test("working parents need no child record; other reporters do not count as Pi children", () => {
  const working = { address: "t1", status: "working" };
  const idle = { address: "t2", status: "idle" };
  const terminals = [
    { address: "t1" },
    { address: "t2", records: { other: { app: "other", state: "working" } } },
  ];
  assert.deepEqual(inProgressAgents([working, idle], terminals), [working]);
});

test("Pixi shows the task without its environment, arguments, or shell source", () => {
  function activity(...args) {
    const foreground = { name: "pixi.exe", argv: ["pixi", ...args] };
    return commandActivity([{ ...shell, foreground }], [pane], spaces);
  }
  const [task] = activity("run", "-e", "dev", "test", "--verbose");
  assert.equal(task.title, "pixi run test");
  assert.equal(task.program.icon, "mods/repo-navigator/pixi.svg");
  assert.equal(task.status, "working");
  assert.equal(activity("r", "--manifest-path", "pixi.toml", "build")[0].title, "pixi run build");
  assert.equal(activity("run", "echo private")[0].title, "pixi run");
  assert.equal(activity("install")[0].title, "pixi install");
  assert.deepEqual(activity("shell"), []);
  assert.deepEqual(activity("s"), []);
});

const spaces = [{ name: "Project", tabs: [{ id: "remote/tab" }] }];
const pane = { terminal: "remote/t1", pane: "remote/p1", tab: "remote/tab", focused: true };
const shell = { address: pane.terminal, state: "live", argv: ["zsh", "-l"] };

test("Cargo activity follows the foreground process in its own space", () => {
  const terminal = {
    ...shell,
    foreground: { name: "cargo.exe", argv: ["cargo", "+nightly", "b"] },
  };
  const rows = () => commandActivity([terminal], [pane, { ...pane, terminal: "t1" }], spaces);
  const [build] = rows();
  assert.equal(rows().length, 1);
  assert.equal(build.title, "cargo build");
  assert.equal(build.program.icon, "icons/cargo.svg");
  assert.equal(build.space_name, "Project");
  assert.equal(build.status, "working");
  assert.equal(build.pane, pane.pane);
  terminal.foreground = { name: "zsh", argv: shell.argv };
  assert.deepEqual(rows(), []);
});

test("Cargo checks and tests count, but unrelated commands, agents and finished terminals do not", () => {
  for (const command of ["check", "test", "clippy", "nextest"]) {
    const terminal = { ...shell, foreground: { name: "cargo", argv: ["cargo", command] } };
    assert.equal(commandActivity([terminal], [pane], spaces)[0].title, `cargo ${command}`);
  }
  const plugin = { ...shell, foreground: { name: "cargo-nextest" } };
  assert.equal(commandActivity([plugin], [pane], spaces)[0].title, "cargo nextest");
  assert.deepEqual(commandActivity([plugin], [{ ...pane, status: "working" }], spaces), []);
  assert.deepEqual(commandActivity([{ ...plugin, state: "finished" }], [pane], spaces), []);
  const fmt = { ...shell, foreground: { name: "cargo", argv: ["cargo", "fmt"] } };
  assert.deepEqual(commandActivity([fmt], [pane], spaces), []);
});
