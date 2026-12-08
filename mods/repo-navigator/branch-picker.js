import { div } from "gpui-kit";
import { h_flex, Input, InputState, ScrollHandle, v_flex } from "gpui-base";
import { closeOverlay, theme } from "herdr";
import { queue } from "./removal.js";
import { matchingBranches } from "./worktree-search.js";

export class BranchPicker {
  constructor(rows, overlay, choose, cx) {
    this.rows = rows;
    this.overlay = overlay;
    this.choose = choose;
    this.selected = 0;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Filter by branch, repository, or path…" });
    this.input.on("change", (_e, cx) => {
      this.selected = 0;
      this.scroll.scroll_to_item(0);
      cx.notify();
    });
    this.input.on("submit", () => this.open(this.matches()[this.selected]));
    this.input.focus();
  }

  matches() {
    return matchingBranches(
      this.rows,
      this.input.value(),
      queue().map((job) => job.tree.path),
    );
  }

  open(row) {
    if (!row || !this.matches().includes(row)) return;
    closeOverlay(this.overlay);
    this.choose(row);
  }

  render() {
    const t = theme();
    const rows = this.matches();
    this.selected = Math.max(0, Math.min(this.selected, rows.length - 1));
    return v_flex()
      .id("worktree-search")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(14)
      .gap(8)
      .bg(t.popover)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(this.overlay);
        else if (rows.length && (e.key === "up" || e.key === "down")) {
          const step = e.key === "up" ? -1 : 1;
          this.selected = (this.selected + step + rows.length) % rows.length;
          this.scroll.scroll_to_item(this.selected);
          cx.notify();
        } else return;
        cx.stop_propagation();
      })
      .child(div().text_size(15).font_semibold().child("Search worktree branches"))
      .child(
        h_flex()
          .h(34)
          .flex_none()
          .px(9)
          .rounded(6)
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(13)),
      )
      .child(
        v_flex()
          .id("worktree-search-results")
          .flex_1()
          .min_h(0)
          .track_scroll(this.scroll)
          .overflow_y_scrollbar()
          .when(!rows.length, (el) =>
            el.child(
              div()
                .p(8)
                .text_size(13)
                .text_color(t.dim)
                .child(
                  this.rows.length
                    ? "No matching worktree branches."
                    : "No local worktree branches found.",
                ),
            ),
          )
          .children(
            rows.map((row, i) =>
              v_flex()
                .id(`worktree-result-${i}`)
                .flex_none()
                .px(8)
                .py(4)
                .rounded(5)
                .cursor_pointer()
                .tooltip(row.path)
                .when(i === this.selected, (el) => el.bg(t.selected))
                .hover((el) => el.bg(t.hover))
                .on_click(() => this.open(row))
                .child(div().truncate().text_size(13).child(row.branch))
                .child(
                  div()
                    .truncate()
                    .text_size(11)
                    .text_color(t.dim)
                    .child(`${row.repo} · ${row.path}`),
                ),
            ),
          ),
      );
  }
}
