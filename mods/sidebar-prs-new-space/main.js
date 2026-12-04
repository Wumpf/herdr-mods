import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, focused, props, run, closeOverlay, pickFolder, theme } from "herdr";

const basename = (path) => path.trim().split(/[\\/]/).filter(Boolean).pop() || "";

export default class NewSpace extends View {
  init(_props, cx) {
    const space = spaces().find((s) => s.active);
    this.machine = space?.machine || "";
    const path = focused()?.cwd || space?.folder || "";
    this.folder = InputState.new({ value: path });
    this.suggestion = basename(path);
    this.name = InputState.new({ value: this.suggestion });
    this.folder.on("change", (_e, cx) => {
      const next = basename(this.folder.value());
      if (this.name.value() === this.suggestion) this.name.set_value(next);
      this.suggestion = next;
      cx.notify();
    });
    this.handle = cx.focus_handle();
    for (const field of [this.folder, this.name]) {
      field.on("focus", (_e, cx) => {
        this.active = field;
        cx.notify();
      });
      field.on("submit", () => this.create());
    }
    this.folder.focus();
  }

  create() {
    const folder = this.folder.value().trim(),
      name = this.name.value().trim();
    if (!folder) return this.folder.focus();
    if (!name) return this.name.focus();
    run("space.new", { folder, name, machine: this.machine });
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme();
    const field = (state) =>
      Input.new(state)
        .h(34)
        .px(8)
        .rounded(6)
        .border_1()
        .border_color(this.active === state ? t.accent : t.input)
        .bg(t.background);
    const button = (id, label, action) =>
      div()
        .id(id)
        .px(10)
        .py(7)
        .rounded(6)
        .bg(id === "create" ? t.solid : t.raised)
        .text_color(id === "create" ? t.solid_foreground : t.foreground)
        .cursor_pointer()
        .hover((s) => s.opacity(0.85))
        .on_click(action)
        .child(label);
    return v_flex()
      .id("new-space-dialog")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "tab") (this.active === this.folder ? this.name : this.folder).focus();
        else return;
        cx.stop_propagation();
      })
      .w_full()
      .p(16)
      .gap(8)
      .bg(t.popover)
      .text_color(t.foreground)
      .text_size(13)
      .child(div().font_semibold().text_size(15).child("New space in…"))
      .child(
        div()
          .text_color(t.dim)
          .child(this.machine ? "Folder on " + this.machine : "Folder on this computer"),
      )
      .child(
        h_flex()
          .items_center()
          .gap(6)
          .child(div().min_w(0).flex_1().child(field(this.folder)))
          .when(!this.machine, (el) =>
            el.child(
              button("browse", "Browse…", (_e, cx) =>
                cx.spawn(async (cx) => {
                  const folder = await pickFolder({ prompt: "Choose folder" });
                  if (folder) this.folder.set_value(folder);
                  cx.notify();
                }),
              ),
            ),
          ),
      )
      .child(div().text_color(t.dim).child("Space name"))
      .child(field(this.name))
      .child(
        h_flex()
          .justify_end()
          .gap(8)
          .child(button("cancel", "Cancel", () => closeOverlay(props().overlay)))
          .child(button("create", "Create", () => this.create())),
      );
  }
}
