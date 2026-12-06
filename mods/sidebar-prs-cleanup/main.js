import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, settings, theme, closeOverlay, exec } from "herdr";
import { checkoutResolver } from "./checkout-id.js";
import { inspect, pullRequest, enqueue } from "./removal.js";

export default class Cleanup extends View {
  init(_, cx) {
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.scan(cx);
  }

  scan(cx) {
    this.rows = [];
    this.phase = "scan";
    cx.notify();
    cx.spawn(async (cx) => {
      const p = props() ?? {};
      this.repo = p.repo;
      let trees = p.trees ?? [];
      if (p.folder) {
        try {
          const info = await exec(
            "git",
            [
              "rev-parse",
              "--path-format=absolute",
              "--git-common-dir",
              "--show-toplevel",
              "--abbrev-ref",
              "HEAD",
            ],
            { cwd: p.folder },
          );
          if (info.code) throw Error(info.stderr);
          const [repo, path, branch] = info.stdout.trimEnd().split(/\r?\n/);
          if (p.exact && !(await checkoutResolver(exec).resolve(p.folder, [path], true)))
            throw Error("The selected worktree has moved.");
          this.repo = repo;
          trees = [{ path, branch: branch === "HEAD" ? "(detached)" : branch }];
        } catch (e) {
          this.rows.push({ tree: { branch: p.folder, path: p.folder }, error: String(e) });
        }
      }
      for (const tree of trees) {
        const row = { tree };
        try {
          row.pr = p.folder ? null : await pullRequest(tree);
          if (!p.folder && !row.pr) continue;
          row.check = await inspect(tree, row.pr);
          row.selected = !row.check.blocked && (!!p.folder || !row.check.review);
        } catch (e) {
          row.error = String(e);
        }
        this.rows.push(row);
        cx.notify();
      }
      this.phase = "review";
      cx.notify();
    });
  }

  remove(cx) {
    if (this.phase !== "review") return;
    const queue = this.rows.filter((r) => r.selected);
    if (!queue.length) return;
    enqueue(queue.map(({ tree, pr, check }) => ({ repo: this.repo, tree, pr, check })));
    this.phase = "queued";
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme(),
      ready = this.phase === "review";
    const count = this.rows.filter((r) => r.selected).length;
    const codeFont = settings().font_family ?? "JetBrains Mono";
    const button = (id, label, primary, click) =>
      h_flex()
        .id(id)
        .px(10)
        .h(28)
        .items_center()
        .rounded(5)
        .bg(primary ? t.solid : t.surface)
        .text_color(primary ? t.solid_foreground : t.foreground)
        .cursor_pointer()
        .hover((s) => s.opacity(0.8))
        .on_click(click)
        .child(label);
    const note = (msg) => div().text_size(12).text_color(t.muted).child(msg);
    return v_flex()
      .id("review-worktrees")
      .track_focus(this.focus)
      .on_key_down((e, cx) => {
        if (e.key === "enter" && props()?.folder && ready && count) this.remove(cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(16)
      .gap(8)
      .bg(t.popover)
      .text_size(13)
      .text_color(t.foreground)
      .child(
        div()
          .font_semibold()
          .text_size(16)
          .child(
            props()?.folder ? "Remove worktree?" : `Clean up worktrees · ${props()?.name ?? ""}`,
          ),
      )
      .child(
        note(
          props()?.folder
            ? props().folder
            : "Remove checkouts, not branches. Only clean, merged worktrees with no linked spaces are selected by default.",
        ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .gap(6)
          .children(
            this.rows.map((row) => {
              const { tree, pr, check: c } = row;
              const canPick = !props()?.folder && ready && c && !c.blocked && !row.error;
              const entries = Object.entries(c?.groups ?? {}).filter(([, paths]) => paths.length);
              return v_flex()
                .flex_none()
                .px(10)
                .py(7)
                .gap(3)
                .rounded(5)
                .bg(t.raised)
                .child(
                  h_flex()
                    .items_center()
                    .gap(6)
                    .child(
                      div()
                        .flex_1()
                        .truncate()
                        .tooltip(tree.path)
                        .font_semibold()
                        .child(tree.branch),
                    )
                    .when(canPick, (el) =>
                      el.child(
                        button(
                          tree.path + ":pick",
                          row.selected ? "✓ Selected" : "Select",
                          row.selected,
                          (_e, cx) => {
                            row.selected = !row.selected;
                            cx.notify();
                          },
                        ),
                      ),
                    ),
                )
                .child(
                  note(
                    [
                      pr && `#${pr.number} ${pr.state.toLowerCase()}`,
                      row.error
                        ? "Skipped · " + row.error
                        : c.blocked
                          ? "Blocked · " + c.blocked
                          : c.review
                            ? "Review before removing"
                            : "Ready to remove",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ),
                )
                .when(c, (el) =>
                  el
                    .child(note(c.commits))
                    .when(c.force, (e) =>
                      e.child(
                        note("Removal discards local changes and any checked-out submodule data."),
                      ),
                    )
                    .when(c.unpushed.length, (e) =>
                      e.child(note("Unpushed submodule commits: " + c.unpushed.join(", "))),
                    )
                    .when(c.linked.length, (e) =>
                      e.child(note("Also closes: " + c.linked.map((s) => s.name).join(", "))),
                    )
                    .when(c.groups.Ignored.length, (e) =>
                      e.child(note("Removal also deletes the ignored files and folders below.")),
                    )
                    .children(
                      entries.map(([label, paths]) =>
                        v_flex()
                          .gap(2)
                          .py(3)
                          .child(
                            div().font_semibold().text_size(12).child(`${label} (${paths.length})`),
                          )
                          .children(
                            paths
                              .slice(0, row.details ? paths.length : 2)
                              .map((path) =>
                                div()
                                  .px(8)
                                  .font_family(codeFont)
                                  .text_size(12)
                                  .truncate()
                                  .tooltip(path)
                                  .child(path),
                              ),
                          ),
                      ),
                    )
                    .when(
                      entries.some(([, paths]) => paths.length > 2),
                      (e) =>
                        e.child(
                          button(
                            tree.path + ":paths",
                            row.details ? "Show less" : "Show all paths",
                            false,
                            (_e, cx) => {
                              row.details = !row.details;
                              cx.notify();
                            },
                          ),
                        ),
                    ),
                );
            }),
          ),
      )
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(
            div()
              .flex_1()
              .text_color(t.muted)
              .child(
                !ready
                  ? this.phase === "scan"
                    ? props()?.folder
                      ? "Checking for local work…"
                      : "Checking pull requests…"
                    : "Queued"
                  : !this.rows.length
                    ? "No closed or merged PR worktrees found."
                    : count
                      ? `${count} selected`
                      : "None selected",
              ),
          )
          .when(ready, (el) =>
            el.child(button("refresh", "Refresh", false, (_e, cx) => this.scan(cx))),
          )
          .child(button("close", "Cancel", false, () => closeOverlay(props().overlay)))
          .when(ready && count, (el) =>
            el.child(
              button(
                "remove",
                `Remove ${count} worktree${count === 1 ? "" : "s"}`,
                true,
                (_e, cx) => this.remove(cx),
              ),
            ),
          ),
      );
  }
}
