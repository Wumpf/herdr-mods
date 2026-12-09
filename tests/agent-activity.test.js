import assert from "node:assert/strict";
import test from "node:test";
import { inProgressAgents } from "../mods/repo-navigator/agent-activity.js";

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
