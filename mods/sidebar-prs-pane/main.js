// Workbench variant of Herdr's pane header. Keep the stock icons and controls.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, shared, setShared } from "herdr";
import { trackHeader } from "./geometry.js";

const geometryKey = "workbench.paneHeaders";

function publish(pane, bounds) {
  const headers = shared(geometryKey) ?? {};
  const old = headers[pane];
  if (
    old &&
    old.x === bounds.x &&
    old.y === bounds.y &&
    old.width === bounds.width &&
    old.bottom === bounds.bottom
  )
    return;
  const live = new Set(panes().map((p) => p.pane));
  if (!live.has(pane)) return;
  for (const id of Object.keys(headers)) if (!live.has(id)) delete headers[id];
  headers[pane] = bounds;
  setShared(geometryKey, headers);
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint
    ? svg(p.icon).size(size).flex_none().text_color(color)
    : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() {
    this.hovered = false;
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    const t = theme();
    const pane = props()?.pane;
    const p = panes().find((p) => p.pane === pane);
    if (!p) return div();
    const name =
      p.name ||
      ((p.program?.agent || p.program?.shell) && p.program.name) ||
      p.title ||
      p.program?.name ||
      "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    // Herdr only marks unzoomed panes in splits as movable.
    if (p.movable && this.trackedPane !== pane) {
      this.trackedPane = pane;
      this.track = trackHeader((bounds) => publish(pane, bounds));
    }
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .border_b(1)
      .when(p.movable, (el) => {
        // Workbench ends the tab area above the 28px status bar and 8px padding.
        const bottom = window.viewport_size().height - 36;
        return el.on_window_mouse_move((e, cx) => this.track(e.bounds, bottom, cx));
      })
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => {
        this.hovered = hovered;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(
        div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name),
      )
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", (el) =>
        el.child(
          svg("mods/workspace-chrome/spinner.svg")
            .size(12)
            .flex_none()
            .text_color(t.working)
            .spin(900),
        ),
      )
      .when(st === "blocked", (el) =>
        el.child(
          div()
            .flex_none()
            .px(6)
            .h(18)
            .flex()
            .items_center()
            .rounded(5)
            .bg(t.blocked + "26")
            .text_size(10.5)
            .font_semibold()
            .text_color(t.blocked)
            .child("Needs you"),
        ),
      )
      .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, (el) =>
        el
          .child(
            this.button(t, `ph-r-${pane}`, "split-right", "pane.split", {
              direction: "right",
              pane,
            }),
          )
          .child(
            this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }),
          )
          .child(
            this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }),
          )
          .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })),
      );
  }
}
