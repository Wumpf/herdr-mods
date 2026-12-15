import assert from "node:assert/strict";
import test from "node:test";
import { splitRects } from "../mods/repo-navigator/split-preview.js";
import { trackHeader } from "../mods/sidebar-prs-pane/geometry.js";

const cells = [{ pane: "a" }, { pane: "b" }];

test("stacked panes keep pane order even when the lower pane comes first", () => {
  const headers = {
    a: { x: 507, y: 897, width: 2684, bottom: 1734 },
    b: { x: 507, y: 51, width: 2684, bottom: 1734 },
  };
  assert.deepEqual(splitRects(cells, headers), [
    { left: 0, top: 8, width: 18, height: 6 },
    { left: 0, top: 0, width: 18, height: 7 },
  ]);
});

test("a split in the right column leaves the left pane full height", () => {
  const headers = {
    a: { x: 100, y: 50, width: 600, bottom: 650 },
    b: { x: 710, y: 50, width: 290, bottom: 650 },
    c: { x: 710, y: 250, width: 290, bottom: 650 },
  };
  assert.deepEqual(splitRects([...cells, { pane: "c" }], headers), [
    { left: 0, top: 0, width: 12, height: 14 },
    { left: 13, top: 0, width: 5, height: 4 },
    { left: 13, top: 5, width: 5, height: 9 },
  ]);
});

test("incomplete or conflicting samples use the fallback", () => {
  const a = { x: 0, y: 50, width: 600, bottom: 650 };
  assert.equal(splitRects(cells, { a }), null);
  assert.equal(splitRects(cells, { a, b: { ...a } }), null);
  assert.equal(splitRects(cells, { a, b: { ...a, x: 610, bottom: 700 } }), null);
});

test("ordinary pointer movement schedules nothing after the first sample; a drag publishes once", () => {
  const writes = [];
  const track = trackHeader((sample) => writes.push(sample));
  const timers = [];
  const cx = { timer: { after: (_, callback) => timers.push(callback) } };
  const move = (width) => track({ x: 100, y: 50, width }, 650, cx);
  move(400);
  timers.shift()(cx);
  for (let i = 0; i < 100000; i++) move(400);
  assert.equal(timers.length, 0);
  assert.equal(writes.length, 1);
  for (let i = 1; i <= 1000; i++) {
    move(400 + i);
    assert.equal(timers.length, 1);
    if (i % 100 === 0) timers.shift()(cx);
  }
  assert.equal(writes.length, 1);
  timers.shift()(cx);
  assert.equal(timers.length, 0);
  assert.deepEqual(writes.map((w) => w.width), [400, 1400]);
});
