import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, run, props, closeOverlay, theme, appHome, readTextFile } from "herdr";
import { addWorktree, describePlan, gitOutput, planWorktree } from "./worktree.js";

export class NewWorktree {
  constructor(folder, on, cx) {
    this.folder = folder;
    this.on = on;
    this.input = InputState.new({ placeholder: "Branch name" });
    this.handle = cx.focus_handle();
    this.revision = 0;
    this.git = (args) => exec("git", args, { cwd: folder, on, timeout: 600_000 });
    this.input.on("change", (_e, cx) => this.schedulePreview(cx));
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.focus();
    cx.timer.after(100, () => this.input.focus());
  }

  async preview(branch) {
    if (!this.folder) throw new Error("The space has no checkout folder.");
    const output = (args) => gitOutput(this.git, args);
    const plan = await planWorktree(this.git, branch);
    const raw = await readTextFile(`${appHome()}/settings.json`);
    const directory = JSON.parse(raw ?? "{}")?.worktrees?.directory ?? "~/.herdr/worktrees";
    const root = await output([
      "-c",
      `herdr.worktrees=${directory.replace(/\\/g, "/")}`,
      "config",
      "--path",
      "--get",
      "herdr.worktrees",
    ]);
    if (!/^(?:\/|[A-Za-z]:[\\/])/.test(root))
      throw new Error("worktrees.directory must be an absolute path or start with ~/.");
    const common = await output(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const name = common
      .replace(/\/(?:\.git|\.bare)$/, "")
      .split("/")
      .at(-1);
    const slug = branch
      .normalize("NFC")
      .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-")
      .replace(/^-+|-+$/g, "");
    if (!slug || slug === "." || slug === "..")
      throw new Error("This branch name has no usable folder name.");
    const path = `${root.replace(/\/$/, "")}/${name}/${slug}`;
    return { plan, path };
  }

  schedulePreview(cx) {
    const revision = ++this.revision;
    const branch = this.input.value().trim();
    this.previewed = null;
    this.error = "";
    cx.notify();
    if (!branch) return;
    cx.timer.after(400, (cx) => {
      if (revision !== this.revision) return;
      cx.spawn(async (cx) => {
        try {
          const preview = await this.preview(branch);
          if (revision === this.revision) this.previewed = preview;
        } catch (error) {
          if (revision === this.revision) this.error = String(error);
        }
        cx.notify();
      });
    });
  }

  submit(cx) {
    const shown = this.previewed;
    if (!shown || this.busy || shown.plan.branch !== this.input.value().trim()) return;
    const revision = this.revision;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { plan, path } = await this.preview(shown.plan.branch);
        if (revision !== this.revision) return;
        if (path !== shown.path || describePlan(plan) !== describePlan(shown.plan)) {
          this.previewed = { plan, path };
          throw new Error("The plan changed. Review it before creating the worktree.");
        }
        await addWorktree(this.git, plan, path);
        run("space.new", { folder: path, machine: this.on ?? "" });
        closeOverlay(props().overlay);
      } catch (error) {
        this.error = String(error);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const ready = !this.busy && Boolean(this.previewed);
    let summary = "Enter a branch name to preview the worktree.";
    if (this.busy) summary = "Creating worktree…";
    else if (this.previewed) summary = describePlan(this.previewed.plan);
    else if (this.input.value().trim()) summary = this.error ? "" : "Looking up branch…";
    return v_flex()
      .id("new-worktree")
      .size_full()
      .text_size(13)
      .track_focus(this.handle)
      .p(16)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .on_key_down((e) => {
        if (e.key === "escape" && !this.busy) closeOverlay(props().overlay);
      })
      .child(div().font_semibold().child("New worktree"))
      .child(div().text_color(t.muted).child("Branch name"))
      .child(
        Input.new(this.input)
          .w_full()
          .h(34)
          .px(10)
          .items_center()
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .rounded(6),
      )
      .when(Boolean(summary), (el) => el.child(div().text_size(12).child(summary)))
      .when(Boolean(this.previewed), (el) =>
        el.child(
          div().text_size(12).text_color(t.muted).child(`Open a space in ${this.previewed.path}`),
        ),
      )
      .when(Boolean(this.error), (el) =>
        el.child(div().text_size(12).text_color(t.blocked).child(this.error)),
      )
      .child(div().flex_1())
      .child(
        h_flex()
          .w_full()
          .justify_end()
          .items_center()
          .gap(8)
          .child(
            div()
              .id("cancel")
              .px(10)
              .py(7)
              .rounded(6)
              .bg(t.raised)
              .opacity(this.busy ? 0.5 : 1)
              .when(!this.busy, (el) =>
                el.cursor_pointer().on_click(() => closeOverlay(props().overlay)),
              )
              .child("Cancel"),
          )
          .child(
            div()
              .id("create")
              .px(10)
              .py(7)
              .rounded(6)
              .bg(t.solid)
              .text_color(t.solid_foreground)
              .opacity(ready ? 1 : 0.5)
              .when(ready, (el) => el.cursor_pointer().on_click((_e, cx) => this.submit(cx)))
              .child("Create worktree"),
          ),
      );
  }
}
