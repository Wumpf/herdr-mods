// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.

import { samePath } from "./paths.js";
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  run,
  props,
  closeOverlay,
  openOverlay,
  theme,
  keys,
  terminals,
  window,
  spaces,
  panes,
  agents,
  exec,
  notify,
  setShared,
} from "herdr";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return s.folder || panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: folder,
    on,
  });
  if (top.code !== 0 || common.code !== 0) return null;
  return samePath(common.stdout.trim(), top.stdout.trim().replace(/\/$/, "") + "/.git", on)
    ? "main"
    : "linked";
}

function worktreeItems(folder) {
  return [
    ["New worktree", "worktree", { folder, action: "new" }],
    ["Open worktree", "worktree", { folder, action: "open" }],
  ];
}

function vscode(path) {
  return ["Open in VS Code", "vscode.open", { path }];
}

function launchLocal(action, { path, url }, platform) {
  if (platform === "windows") {
    // Pass the folder as cwd, never as PowerShell source.
    if (action === "vscode.open")
      return exec(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          "$ErrorActionPreference = 'Stop'; & (Get-Command code.cmd -CommandType Application).Source .; exit $LASTEXITCODE",
        ],
        { cwd: path },
      );
    if (action === "finder.reveal")
      return exec(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `Start-Process explorer.exe -ArgumentList ('/select,"' + (Get-Location).Path + '"')`,
        ],
        { cwd: path },
      );
  }
  if (action === "vscode.open") return exec("/usr/bin/open", ["-b", "com.microsoft.VSCode", path]);
  if (action === "finder.reveal") return exec("/usr/bin/open", ["-R", path]);
  if (!/^linear:\/\/review\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url))
    throw new Error("Invalid PR link");
  if (platform === "windows") return exec("rundll32.exe", ["url.dll,FileProtocolHandler", url]);
  return exec("/usr/bin/open", [url]);
}

function prItems(url) {
  return url
    ? [
        ["Open PR in GitHub", "pr.open", { url }],
        [
          "Open PR in Linear",
          "pr.open",
          { url: url.replace(/^https:\/\/[^/]+\//, "linear://review/") },
        ],
      ]
    : [];
}

// Mark the first action in each section. Dividers are not keyboard targets.
function sections(...groups) {
  return groups
    .filter((group) => group.length)
    .flatMap((group, i) => group.map((item, j) => [...item, i > 0 && j === 0]));
}

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "space-view":
      return [
        ["Flat list", "space.view", { grouped: false }],
        ["By repository", "space.view", { grouped: true }],
      ];
    case "new-space":
      return [
        ["New space", "space.new", {}],
        ["Choose folder and name…", "space.dialog", {}],
      ];
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      return [
        ...(inTab
          ? [
              ["Rename", "pane.rename", { pane: tg.pane }],
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? [
                    "Use Herdr right-click menu",
                    "terminal.right_click",
                    { terminal: term.address, to: "menu" },
                  ]
                : [
                    "Send right-clicks to pane",
                    "terminal.right_click",
                    { terminal: term.address, to: "program" },
                  ],
            ]
          : []),
        ...(parent
          ? [
              [
                `Send back to ${parent.name || parent.address}`,
                "terminal.park",
                { terminal: term.address },
              ],
            ]
          : []),
        ...(inTab ? [["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab": {
      const cells = panes().filter((p) => p.tab === tg.id);
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        [
          "Close",
          "tab.close",
          {
            id: tg.id,
            confirmed:
              cells.length === 1 &&
              !!cells[0].terminal &&
              !agents().some((a) => a.tab === tg.id && a.status === "working"),
          },
        ],
      ];
    }
    case "repository":
      return worktreeItems(tg.path);
    case "checkout":
      return sections(
        tg.topLevel ? worktreeItems(tg.path) : [],
        [
          tg.space
            ? ["Focus space", "space.select", { id: tg.space }]
            : ["Open as space", "space.new", { folder: tg.path, machine: "" }],
          vscode(tg.path),
          [
            window()?.platform === "windows" ? "Reveal in Explorer" : "Reveal in Finder",
            "finder.reveal",
            { path: tg.path },
          ],
        ],
        prItems(p.prUrl),
        [
          ["Copy worktree path", "clipboard.copy", { text: tg.path }],
          ...(tg.branch && tg.branch !== "(detached)"
            ? [["Copy branch name", "clipboard.copy", { text: tg.branch }]]
            : []),
        ],
        tg.removable
          ? [
              [
                "Remove worktree…",
                "worktree",
                { folder: tg.path, space: tg.space, action: "remove" },
              ],
            ]
          : [],
      );
    case "space": {
      const space = spaces().find((s) => s.id === tg.id);
      return sections(
        space?.folder && !space.machine ? [vscode(space.folder)] : [],
        prItems(p.prUrl),
        [
          ["Rename", "space.rename", { id: tg.id }],
          ...(git
            ? [
                ["New worktree", "worktree", { space: tg.id, action: "new" }],
                ["Open worktree", "worktree", { space: tg.id, action: "open" }],
              ]
            : []),
        ],
        [
          ...(git === "linked"
            ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]]
            : []),
          [
            "Close",
            "space.close",
            {
              id: tg.id,
              confirmed: !agents().some((a) => a.space === tg.id && a.status === "working"),
            },
          ],
        ],
      );
    }
    default:
      return [
        ["New space", "space.new", {}],
        ["New space in…", "space.dialog", {}],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
      ];
  }
}

function menuIcon(command, args) {
  if (command === "pr.open") return "mods/repo-navigator/pull-request.svg";
  if (command === "finder.reveal") return "mods/workspace-chrome/folder.svg";
  if (command === "space.select") return "mods/workspace-chrome/layers.svg";
  if (command === "clipboard.copy") return "mods/reviewer/copy.svg";
  if (command === "vscode.open") return "mods/sidebar-prs-menu/vscode.svg";
  const name =
    command === "space.dialog"
      ? "folder-plus"
      : command.endsWith(".close")
        ? "x"
        : command.endsWith(".rename")
          ? "square-pen"
          : command.endsWith(".new")
            ? "plus"
            : command === "worktree"
              ? "git-branch"
              : command === "app.help"
                ? "terminal"
                : command === "app.theme"
                  ? "settings"
                  : command === "pane.split"
                    ? args?.direction === "down"
                      ? "panel-bottom"
                      : "panel-right"
                    : command === "pane.zoom"
                      ? "square"
                      : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find(
    (b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`),
  );
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    if (p?.tab === "space-view") this.at = p.grouped ? 1 : 0;
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(i, cx) {
    const it = items(props(), this.git)[i];
    if (!it) return;
    if (it[1] === "clipboard.copy") {
      cx.write_to_clipboard(it[2].text);
      closeOverlay(props()?.overlay);
      return;
    }
    if (it[1] === "pr.open" && /^https?:\/\//i.test(it[2].url)) {
      cx.open_url(it[2].url);
      closeOverlay(props()?.overlay);
      return;
    }
    if (["pr.open", "vscode.open", "finder.reveal"].includes(it[1])) {
      const platform = window()?.platform;
      const finder = it[1] === "finder.reveal";
      const editor = it[1] === "vscode.open";
      const overlay = props()?.overlay;
      cx.spawn(async () => {
        try {
          const r = await launchLocal(it[1], it[2], platform);
          if (r.code !== 0) throw new Error(r.stderr);
        } catch (err) {
          notify({
            title: editor
              ? "Could not open VS Code"
              : finder
                ? "Could not reveal worktree"
                : "Could not open PR",
            body: String(err),
            level: "error",
          });
        }
        closeOverlay(overlay);
      });
      return;
    }
    closeOverlay(props()?.overlay);
    if (it[1] === "space.view") setShared("sidebar-prs.byRepository", it[2].grouped);
    else if (it[1] === "space.dialog")
      openOverlay({ mod: "sidebar-prs-new-space", kind: "dialog", width: 460, height: 248 });
    else if (
      it[1] === "worktree" &&
      it[2].action === "remove" &&
      !spaces().find((s) => s.id === it[2].space)?.machine
    ) {
      const space = spaces().find((s) => s.id === it[2].space);
      const folder = it[2].folder || space?.folder || (space && place(space));
      if (folder)
        openOverlay({
          mod: "sidebar-prs-cleanup",
          kind: "dialog",
          width: 650,
          height: 420,
          props: { folder, exact: !!it[2].folder },
        });
    } else if (it[1] === "worktree")
      openOverlay({
        mod: "worktree",
        kind: "dialog",
        ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
        props: it[2],
      });
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(
              it[3] ??
                (i > 0 &&
                  (it[1].endsWith(".close") ||
                    it[1] === "app.help" ||
                    (it[1] === "app.theme" && list[i - 1][1] !== "app.theme"))),
              (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)),
            )
            .child(
              h_flex()
                .id(`mi-${i}`)
                .h(31)
                .px(8)
                .gap(9)
                .rounded(7)
                .items_center()
                .justify_between()
                .text_color(t.foreground)
                .when(i === this.at, (el) => el.bg(t.selected))
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => this.choose(i, cx))
                .child(
                  it[1] === "space.view"
                    ? div()
                        .w(14)
                        .text_color(t.accent)
                        .child(it[2].grouped === props().grouped ? "✓" : "")
                    : svg(menuIcon(it[1], it[2]))
                        .size(14)
                        .flex_none()
                        .text_color(it[1] === "vscode.open" ? "#23a8f2" : t.muted),
                )
                .child(div().flex_1().child(it[0]))
                .child(div().text_size(11).text_color(t.dim).child(shortcut(it[1], it[2]))),
            ),
        ),
      );
  }
}
