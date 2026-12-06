import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, notify, theme, shared, setShared } from "herdr";

// The persistent sidebar owns the move. This popup closes before park/keep finish.
function requestMove(request) {
  if (shared("one-sidebar.move")) {
    notify({ title: "Another tab move is in progress", level: "info" });
    return;
  }
  setShared("one-sidebar.move", request);
}

function items(p) {
  if (p.prUrl) {
    const match = /^https:\/\/[^/]+\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(p.prUrl);
    if (!match) return [];
    const pr = { url: p.prUrl, repo: match[1], number: Number(match[2]) };
    return ["GitHub", "Linear"].map((name) => ({
      label: "Open in " + name,
      icon: "branch",
      act: () =>
        setShared("github-prs.request", { at: Date.now(), pr, browser: name.toLowerCase() }),
    }));
  }
  if (p.split) {
    return [
      { label: "Separate tabs", icon: "layers", act: () => requestMove({ split: p.split }) },
      { label: "Rename", icon: "square-pen", act: () => run("tab.rename", { id: p.split }) },
    ];
  }
  return [
    {
      label: "Open in split view",
      icon: "panel-right",
      act: () => requestMove({ ids: p.ids ?? [] }),
    },
  ];
}

export default class OneSidebarMenu extends View {
  init(_props, cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  choose(i) {
    const p = props() ?? {};
    const it = items(p)[i];
    if (!it) return;
    closeOverlay(p.overlay);
    it.act();
  }

  render() {
    const t = theme();
    const list = items(props() ?? {});
    return v_flex()
      .id("one-sidebar-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          h_flex()
            .id(`osm-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .text_color(t.foreground)
            .cursor_pointer()
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click(() => this.choose(i))
            .child(
              svg(`mods/workspace-chrome/${it.icon}.svg`).size(14).flex_none().text_color(t.muted),
            )
            .child(div().flex_1().child(it.label)),
        ),
      );
  }
}
