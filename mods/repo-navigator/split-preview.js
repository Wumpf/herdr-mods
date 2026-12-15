export const iconWidth = 18;
export const iconHeight = 14;

// A pane ends at the next header below it that overlaps horizontally,
// or at the bottom of the tab if there is no such header.
export function splitRects(cells, headers) {
  const boxes = cells.map((p) => headers?.[p.pane]);
  if (boxes.some((b) => !b || b.width <= 0 || b.bottom !== boxes[0].bottom || b.y >= b.bottom))
    return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const minY = Math.min(...boxes.map((b) => b.y));
  // Reserve a one-pixel gutter after each tile, including the last one.
  const x = (n) => Math.round(((iconWidth + 1) * (n - minX)) / (maxX - minX));
  const y = (n) => Math.round(((iconHeight + 1) * (n - minY)) / (boxes[0].bottom - minY));
  const rects = [];
  for (const box of boxes) {
    let bottom = box.bottom;
    for (const other of boxes) {
      const overlaps = other.x < box.x + box.width && box.x < other.x + other.width;
      if (!overlaps || other === box) continue;
      if (other.y === box.y) return null;
      if (other.y > box.y) bottom = Math.min(bottom, other.y);
    }
    const left = x(box.x);
    const top = y(box.y);
    const width = x(box.x + box.width) - left - 1;
    const height = y(bottom) - top - 1;
    if (width < 1 || height < 1) return null;
    rects.push({ left, top, width, height });
  }
  return rects;
}
