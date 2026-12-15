// A divider drag can move a header on every frame. Wait for a quiet interval
// with at most one timer per header. Pointer movement alone does no work.
export function trackHeader(publish) {
  let last;
  let pending = false;
  function settle(cx) {
    const sample = last;
    pending = true;
    cx.timer.after(120, (cx) => {
      if (sample !== last) return settle(cx);
      pending = false;
      publish(sample);
    });
  }
  return ({ x, y, width }, bottom, cx) => {
    if (last && last.x === x && last.y === y && last.width === width && last.bottom === bottom)
      return;
    last = { x, y, width, bottom };
    if (!pending) settle(cx);
  };
}
