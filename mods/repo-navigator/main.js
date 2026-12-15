// Herdr owns space order. Git adds row details and a separate checkout picker.

import { commandActivity, inProgressAgents } from "./agent-activity.js";
import { BranchPicker } from "./branch-picker.js";
import { checkoutResolver } from "./checkout-id.js";
import { containingWorktree, exactPath, folderName as base, inside, samePath } from "./paths.js";
import { directoryState } from "./directory.js";
import { iconHeight, iconWidth, splitRects } from "./split-preview.js";
import { moveTabs, requestKey } from "./split.js";
import { queueKey, queue, remove } from "./removal.js";
import { branchRows, repositoryName, worktreeMatcher, worktreeTarget } from "./worktree-search.js";
import { View, div, svg, image } from "gpui-kit";
import {
  v_flex,
  h_flex,
  v_resizable,
  resizable_panel,
  Input,
  InputState,
  ScrollHandle,
} from "gpui-base";
import {
  checking,
  notify,
  focused,
  nextCommand,
  spaces,
  machines,
  panes,
  agents,
  terminals,
  setAgentOrder,
  run,
  openOverlay,
  props,
  exec,
  hc,
  theme,
  settings,
  shared,
  setShared,
  watchFolder,
  window,
  layout,
} from "herdr";

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

const withFolder = (label, pane, space) =>
  pane?.cwd && space.folder && !samePath(pane.cwd, space.folder, space.machine)
    ? label + " · " + (base(pane.cwd, space.machine) || pane.cwd)
    : label;
const agentName = (a) => a.pane_name || clean(a.title) || a.program?.name || a.address;

function initialTabName(space, cells, here) {
  if (cells.length > 1) {
    const lead = cells.map((p) => here.find((a) => a.pane === p.pane)).find(Boolean) ?? here[0];
    if (lead) return agentName(lead) + (here.length > 1 ? ` +${here.length - 1}` : "");
    const shells = cells.filter((p) => p.terminal);
    if (!shells.length) return null;
    const folders = [...new Set(shells.map((p) => base(p.cwd, space.machine)).filter(Boolean))];
    return folders.length ? "Shell · " + folders.join(" / ") : "Shell";
  }
  if (here.length === 1) return withFolder(agentName(here[0]), cells[0], space);
  if (here.length) return "Agents";
  if (!cells[0]?.terminal) return null;
  const folder = base(cells[0].cwd, space.machine);
  return folder ? "Shell · " + folder : "Shell";
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Use the saved folder so a terminal's cd cannot move its space.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return s.folder || ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd;
}
function localSpaceFolders() {
  const ps = panes();
  return new Map(
    spaces()
      .filter((w) => !w.machine)
      .map((w) => [w.id, place(w, ps)]),
  );
}

const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};

function badge(name, color, t) {
  const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
  return h_flex()
    .size(18)
    .flex_none()
    .rounded(5)
    .bg(fill)
    .items_center()
    .justify_center()
    .text_size(10.5)
    .font_bold()
    .text_color("#ffffff")
    .child([...name][0]?.toUpperCase() ?? "?");
}

const railRule = (t) =>
  railCell(
    div()
      .w(RAIL_CELL - 12)
      .h(1)
      .my(5)
      .bg(t.border),
  );

function splitIcon(cells, headers, t) {
  const icon = h_flex().flex_none().gap(2).tooltip(`${cells.length} panes`);
  const rects = cells.length <= 8 && splitRects(cells, headers);
  if (!rects && cells.length > 4)
    return icon.text_size(11).text_color(t.dim).child(String(cells.length));
  return icon
    .relative()
    .w(iconWidth)
    .h(iconHeight)
    .children(
      cells.map((pane, i) => {
        const tile = div()
          .rounded(1)
          .bg(pane.focused ? t.foreground : t.dim);
        if (!rects) return tile.flex_1().h(iconHeight);
        const { left, top, width, height } = rects[i];
        return tile.absolute().left(left).top(top).w(width).h(height);
      }),
    );
}

function agentIcon(a, t) {
  if (!a.program?.icon) return svg("icons/shell.svg").size(16).flex_none().text_color(t.muted);
  if (a.program.tint) return svg(a.program.icon).size(16).flex_none().text_color(t.foreground);
  return image(a.program.icon).w(16).h(16).flex_none();
}

// A status mark for the corner of a rail icon. The chrome-colored ring keeps it apart from the icon.
function railStatus(status, t) {
  const corner = div().absolute().right(-4).top(-4);
  if (status === "working")
    return corner.child(
      svg("mods/workspace-chrome/spinner.svg").size(9).text_color(t.working).spin(900),
    );
  if (status !== "blocked" && status !== "done") return corner;
  return corner.size(8).rounded(4).border_1().border_color(t.chrome).bg(tone(t, status));
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  rememberPane() {
    const f = focused();
    if (!f?.terminal || !f.pane || f.pane === this.visits[this.visit]) return;
    this.visits.splice(this.visit + 1);
    this.visits.push(f.pane);
    if (this.visits.length > 128) this.visits.shift();
    this.visit = this.visits.length - 1;
  }

  navigateHistory(step, cx) {
    this.rememberPane();
    const live = new Set(
      panes()
        .filter((p) => p.terminal)
        .map((p) => p.pane),
    );
    for (let i = this.visit + step; i >= 0 && i < this.visits.length; i += step) {
      const target = this.visits[i];
      if (!live.has(target) || target === this.visits[this.visit]) continue;
      this.visit = i;
      run("pane.focus", { pane: target });
      break;
    }
    cx.notify();
  }

  onHistoryPress(event, cx) {
    if (event.button !== "back" && event.button !== "forward") return;
    cx.stop_propagation();
    this.navigateHistory(event.button === "back" ? -1 : 1, cx);
  }

  init(_props, cx) {
    const overlay = props();
    if (overlay?.worktreeSearch) {
      this.branchPicker = new BranchPicker(
        overlay.worktreeSearch,
        overlay.overlay,
        ({ path, target }) => {
          const id = worktreeTarget(path, localSpaceFolders(), target);
          if (id) run("space.select", { id });
          else run("space.new", { folder: path, machine: "" });
        },
        cx,
      );
      return;
    }
    this.previousTerminals = new Map();
    this.closedTerminals = [];
    this.visits = [];
    this.visit = -1;
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "search-worktrees") {
          this.searchWorktrees();
          continue;
        }
        if (cmd === "close-tab" || cmd === "close-pane") {
          const tab = spaces()
            .find((s) => s.active)
            ?.tabs?.find((t) => t.active);
          if (!tab) continue;
          const cells = panes().filter((p) => p.tab === tab.id);
          if (cmd === "close-pane" && cells.length !== 1) run("pane.close");
          else
            run("tab.close", {
              id: tab.id,
              confirmed:
                cells.length === 1 &&
                !!cells[0].terminal &&
                !agents().some((a) => a.tab === tab.id && a.status === "working"),
            });
          continue;
        }
        if (cmd === "reopen") {
          this.trackClosed();
          const entry = this.closedTerminals[this.closedTerminals.length - 1];
          if (!entry) notify({ title: "No recently closed terminal" });
          else {
            try {
              const { space, machine, folder, name } = entry;
              const all = spaces();
              const target =
                all.find((s) => s.id === space) ??
                all.find((s) => s.active && (s.machine ?? "") === machine);
              const args = { ...(folder && { folder }), ...(name && { name }) };
              if (target) {
                if (!target.active) run("space.select", { id: target.id });
                run("tab.new", { ...args, space: target.id, focus: true });
              } else {
                run("space.new", {
                  machine,
                  ...(folder && { folder }),
                  ...(name && { tab: name }),
                });
              }
              this.closedTerminals.pop();
            } catch (err) {
              notify({ title: "Could not reopen terminal", body: String(err) });
            }
          }
          continue;
        }
        if (cmd !== "back" && cmd !== "forward") continue;
        this.navigateHistory(cmd === "back" ? -1 : 1, cx);
      }
    });
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Set(); // local repos' git folders
    this.missingFolders = new Set();
    this.machines = [];
    this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
    for (const state of Object.values(this.reconnecting)) state.busy = false;
    this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]"));
    this.splitFolded = new Set(JSON.parse(localStorage.getItem("splits.folded") ?? "[]"));
    this.spaceFolded = new Set(JSON.parse(localStorage.getItem("spaces.folded") ?? "[]"));
    this.changed = JSON.parse(localStorage.getItem("agents.changed") ?? "{}");
    this.hovered = null;
    this.byTab = new Map();
    this.tabById = new Map();
    this.ags = [];
    this.picked = new Set();
    this.pickedSpace = null;
    cx.timer.every(30000, (cx) => cx.notify());
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.refreshMachines(cx));
    this.prs = new Map();
    this.worktrees = new Map();
    this.worktreeFilter = InputState.new({ placeholder: "Filter…" });
    this.worktreeScroll = ScrollHandle.new();
    this.worktreeFilter.on("change", (_e, cx) => {
      this.worktreeScroll.scroll_to_item(0);
      cx.notify();
    });
    this.pendingTreeRepos = new Set();
    // Never replay destructive requests from an earlier session.
    if (!checking()) {
      setShared(queueKey, []);
      setShared(requestKey, null);
    }
    cx.timer.every(5000, (cx) => this.refreshPrs(cx));
    this.foldedWorktreeRepos = new Set(
      JSON.parse(localStorage.getItem("worktrees.foldedRepos") ?? "[]").map((repo) =>
        exactPath(repo),
      ),
    );
    this.repoDirs = new Map(
      JSON.parse(localStorage.getItem("worktree.repos") || "[]").map((repo) => [
        exactPath(repo),
        repo,
      ]),
    );
    this.scanTrees(cx);
    cx.timer.every(30000, (cx) => this.scanTrees(cx));
    // `git status` walks the whole tree, on another machine a process there:
    // only when its answer could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  drain(cx) {
    if (this.removing) return;
    const job = queue()[0];
    if (!job) return;
    this.removing = job.tree.path;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await remove(job, cx);
      } catch (e) {
        notify({ title: "Could not remove " + job.tree.branch, body: String(e), level: "error" });
      } finally {
        setShared(
          queueKey,
          queue().filter((j) => exactPath(j.tree.path) !== exactPath(job.tree.path)),
        );
        this.removing = null;
        this.scanTrees(cx);
        cx.notify();
      }
    });
  }

  drainMove(cx, move) {
    if (!this.removing && !move.running && !checking()) {
      setShared(requestKey, { ...move, running: true });
      cx.spawn(async (cx) => {
        try {
          await moveTabs(move, {
            spaces,
            panes,
            run,
            shared,
            setShared,
            sleep: (ms) => cx.sleep(ms),
          });
        } catch (error) {
          notify({ title: "Could not move tabs", body: String(error), level: "error" });
        } finally {
          setShared(requestKey, null);
          cx.notify();
        }
      });
    }
  }

  checkNew(cx) {
    // Cleanup checks for terminals in a checkout. Do not park them during that check.
    const move = shared(requestKey);
    if (move) this.drainMove(cx, move);
    else this.drain(cx);
    const change = shared("worktree.removal");
    if (change && change.at !== this.removalAt && !this.scanningTrees) {
      this.removalAt = change.at;
      if (change.phase === "removed" && !change.machine) {
        for (const [repo, trees] of this.worktrees)
          this.worktrees.set(
            repo,
            trees.filter((tree) => exactPath(tree.path) !== exactPath(change.path)),
          );
        this.scanTrees(cx);
      }
      cx.notify();
    }
    const now = Date.now();
    const sp = spaces();
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at))
      if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane])
        this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false)
        for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK)
          due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0)
          this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
      } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return (
      machine?.state === "unreachable" &&
      /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "")
    );
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = (this.reconnecting[name] ??= { machine, removed: false });
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const ask = async (args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try {
              error = JSON.parse(r.stdout || r.stderr).error?.message;
            } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        for (const key of keys) await this.check(key, cx);
      }
      const used = new Set(
        Object.values(this.git)
          .filter(Boolean)
          .map((g) => JSON.parse(g.repo))
          .filter(([on]) => !on)
          .map(([, repo]) => repo),
      );
      for (const repo of this.watching) if (!used.has(repo)) this.watching.delete(repo);
      this.refreshing = false;
      await this.resolvePicker();
      cx.notify();
    });
  }

  refreshPrs(cx) {
    if (this.loadingPrs) return;
    const branches = new Map();
    const add = (repo, branch, cwd, on) => {
      if (branch && branch !== "(detached)")
        branches.set(JSON.stringify([repo, branch]), { cwd, on, branch });
    };
    for (const [key, g] of Object.entries(this.git)) {
      if (!g) continue;
      const [on, cwd] = JSON.parse(key);
      add(g.repo, g.branch, cwd, on);
    }
    for (const [repo, trees] of this.worktrees) {
      for (const tree of trees) add(JSON.stringify([null, repo]), tree.branch, tree.path, null);
    }
    for (const key of this.prs.keys()) if (!branches.has(key)) this.prs.delete(key);
    const due = [...branches].filter(([key]) => Date.now() - (this.prs.get(key)?.at ?? 0) >= 60000);
    if (!due.length) return;
    this.loadingPrs = true;
    cx.spawn(async (cx) => {
      try {
        for (const [key, { cwd, on }] of due) {
          let pr = null;
          try {
            const r = await exec(
              "gh",
              ["pr", "view", "--json", "id,number,state,isDraft,headRefName,url"],
              { cwd, on },
            );
            if (r.code === 0) pr = JSON.parse(r.stdout);
            if (pr?.state === "OPEN" && !pr.isDraft) {
              const q = await exec(
                "gh",
                [
                  "api",
                  "graphql",
                  "-f",
                  "query=query($id:ID!){node(id:$id){... on PullRequest{isInMergeQueue}}}",
                  "-f",
                  "id=" + pr.id,
                  "--jq",
                  ".data.node.isInMergeQueue",
                ],
                { cwd, on },
              );
              pr.queued = q.code === 0 && q.stdout.trim() === "true";
            }
          } catch {}
          this.prs.set(key, { at: Date.now(), pr });
          cx.notify();
        }
      } finally {
        this.loadingPrs = false;
      }
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // No optional locks: a status that touched the index would wake the watch again.
      // Writes nothing under .git (index lock, fsmonitor cookie): watch() would wake on it.
      const r = await exec(
        "git",
        [
          "--no-optional-locks",
          "-c",
          "core.fsmonitor=false",
          "status",
          "--porcelain=v2",
          "--branch",
        ],
        { cwd, on },
      );
      this.missingFolders.delete(key);
      if (r.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (/not a git repository/i.test(r.stderr)) this.git[key] = null;
        else {
          this.unsure.add(key);
          this.git[key] ??= null;
        }
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
      const common = await exec(
        "git",
        ["rev-parse", "--path-format=absolute", "--git-common-dir"],
        { cwd, on },
      );
      if (top.code !== 0 || common.code !== 0 || !top.stdout.trim() || !common.stdout.trim())
        throw new Error("Git paths unavailable");
      const reported = common.stdout.trim();
      const repo = on ? reported : (this.repoDirs.get(exactPath(reported)) ?? reported);
      const name =
        base(repo, on) === ".git"
          ? base(repo.slice(0, -5), on)
          : base(repo, on).replace(/\.git$/, "");
      const info = {
        name,
        branch: null,
        ahead: 0,
        behind: 0,
        repo: JSON.stringify([on, repo]),
        linked: !samePath(repo, top.stdout.trim().replace(/\/$/, "") + "/.git", on),
      };
      for (const line of r.stdout.split("\n")) {
        if (line.startsWith("# branch.head ")) info.branch = line.slice(14);
        else if (line.startsWith("# branch.ab ")) {
          const [a, b] = line.slice(12).split(" ");
          info.ahead = Math.abs(parseInt(a, 10)) || 0;
          info.behind = Math.abs(parseInt(b, 10)) || 0;
        }
      }
      info.root = top.stdout.trim();
      this.git[key] = info;
      if (!on && repo && !this.repoDirs.has(exactPath(repo))) {
        this.repoDirs.set(exactPath(repo), repo);
        localStorage.setItem("worktree.repos", JSON.stringify([...this.repoDirs.values()]));
        this.scanTrees(cx);
      }
      if (!on) this.watch(repo, cx);
    } catch {
      if (!on && cwd) {
        const state = await directoryState(cwd, exec, settings()?.wsl);
        if (state === "missing") this.missingFolders.add(key);
        else this.missingFolders.delete(key);
      }
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    this.watching.add(repo);
    cx.spawn(async (cx) => {
      try {
        while (this.watching.has(repo)) {
          const paths = await watchFolder(repo);
          if (!this.watching.has(repo)) break;
          const trees = repo + "/worktrees";
          if (paths.some((path) => samePath(path, repo) || inside(path, trees))) {
            this.scanTrees(cx, [repo]);
          }
          const mine = JSON.stringify([null, repo]);
          this.refreshGit(
            Object.keys(this.git).filter((k) => this.git[k]?.repo === mine),
            cx,
          );
        }
      } catch {
        this.watching.delete(repo);
      }
    });
  }

  menu(w, g) {
    const pr = g && this.prs.get(JSON.stringify([g.repo, g.branch]))?.pr;
    if (pr && pr.headRefName === g.branch && pr.url) {
      openOverlay({
        mod: "sidebar-prs-menu",
        kind: "popup",
        width: 220,
        height: 332,
        props: { tab: "space", target: { id: w.id }, prUrl: pr.url },
      });
      return;
    }
    // A popup is as tall as its items; height is only the most.
    openOverlay({
      mod: "sidebar-prs-menu",
      kind: "popup",
      width: 200,
      height: 292,
      props: { tab: "space", target: { id: w.id } },
    });
  }

  spaceRows(ps) {
    return spaces().map((w, i) => {
      const key = where(w, ps);
      return { w, i, g: this.git[key], missing: this.missingFolders.has(key) };
    });
  }

  scanTrees(cx, repos = this.repoDirs.values()) {
    for (const repo of repos) this.pendingTreeRepos.add(repo);
    if (this.scanningTrees) return;
    this.scanningTrees = true;
    cx.spawn(async (cx) => {
      try {
        for (const repo of this.pendingTreeRepos) {
          // A change during the Git call must queue another read.
          this.pendingTreeRepos.delete(repo);
          const r = await exec("git", ["--git-dir", repo, "worktree", "list", "--porcelain", "-z"]);
          if (r.code !== 0) {
            this.worktrees.delete(repo);
            continue;
          }
          const trees = [];
          for (const [index, entry] of r.stdout.split("\0\0").entries()) {
            const fields = entry.split("\0");
            if (
              !fields[0].startsWith("worktree ") ||
              fields.some((f) => f === "bare" || /^prunable(?: |$)/.test(f))
            )
              continue;
            const ref = fields.find((f) => f.startsWith("branch "));
            trees.push({
              removable: index > 0 && !fields.some((f) => /^locked(?: |$)/.test(f)),
              path: fields[0].slice(9),
              branch: ref ? ref.slice(7).replace(/^refs\/heads\//, "") : "(detached)",
            });
          }
          this.worktrees.set(repo, trees);
        }
        await this.resolvePicker();
      } finally {
        this.scanningTrees = false;
        cx.notify();
      }
    });
  }

  repoGroups(rows) {
    const groups = new Map();
    for (const row of rows) {
      // A terminal's live directory must not determine its space's group.
      const g = row.w.folder && !row.missing ? row.g : null;
      const key = g?.repo ?? null;
      if (!groups.has(key)) groups.set(key, { key, name: g?.name ?? "Other spaces", rows: [] });
      groups.get(key).rows.push(row);
    }
    return [...groups.values()].sort(
      (a, b) =>
        Number(!a.key) - Number(!b.key) ||
        a.name.localeCompare(b.name) ||
        (a.key ?? "").localeCompare(b.key ?? ""),
    );
  }

  // Probe aliases outside render. A later refresh must not inherit stale matches.
  async resolvePicker() {
    const refresh = (this.pickerRefresh = (this.pickerRefresh ?? 0) + 1);
    const paths = [...this.worktrees.values()].flatMap((trees) => trees.map((t) => t.path));
    const resolver = checkoutResolver(exec);
    const targets = new Map();
    const ps = panes();
    for (const { w, g, missing } of this.spaceRows(ps)) {
      if (w.machine || missing) continue;
      const dir = place(w, ps);
      const direct = paths.find((p) => exactPath(p) === exactPath(dir));
      const path = direct ?? (g?.root && (await resolver.resolve(g.root, paths)));
      if (refresh !== this.pickerRefresh) return;
      if (path && (!targets.has(path) || w.active)) targets.set(path, { id: w.id, dir });
    }
    this.pickerTargets = targets;
  }

  searchWorktrees() {
    openOverlay({
      mod: "repo-navigator",
      kind: "dialog",
      width: 640,
      height: 420,
      props: {
        worktreeSearch: branchRows(this.worktrees).map((row) => ({
          ...row,
          target: this.pickerTargets?.get(row.path) ?? null,
        })),
      },
    });
  }

  worktreeHeader(t) {
    return h_flex()
      .h(34)
      .flex_none()
      .items_center()
      .pl(16)
      .pr(8)
      .gap(8)
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Worktrees"))
      .child(
        h_flex()
          .h(24)
          .flex_1()
          .min_w(0)
          .px(5)
          .gap(4)
          .items_center()
          .rounded(5)
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
          .child(Input.new(this.worktreeFilter).flex_1().min_w(0).h_full().text_size(11.5))
          .when(!!this.worktreeFilter.value(), (el) =>
            el.child(
              div()
                .id("worktree-filter-clear")
                .flex_none()
                .px(3)
                .rounded(3)
                .text_color(t.dim)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip("Clear worktree filter")
                .on_click((_e, cx) => {
                  this.worktreeFilter.set_value("");
                  this.worktreeFilter.focus();
                  cx.notify();
                })
                .child("×"),
            ),
          ),
      );
  }

  worktreePicker(t) {
    const query = this.worktreeFilter.value().trim();
    const matches = worktreeMatcher(query);
    const repos = [...this.worktrees]
      .filter(([, trees]) => trees.length)
      .sort(([a], [b]) => a.localeCompare(b));
    if (!repos.length) return [div().p(8).text_color(t.dim).child("No local checkouts found.")];
    const rows = [];
    const targets = this.pickerTargets;
    const current = localSpaceFolders();
    const jobs = queue();
    const focus = focused();
    const activePath =
      focus?.terminal && current.has(focus.space)
        ? containingWorktree(
            focus.cwd,
            repos.flatMap(([, trees]) => trees.map((tree) => tree.path)),
          )
        : null;
    for (const [repo, trees] of repos) {
      const name = repositoryName(repo);
      const visible = query ? trees.filter((tree) => matches(tree, name)) : trees;
      if (!visible.length) continue;
      const busy = jobs.some((j) => exactPath(j.repo) === exactPath(repo));
      const single = trees.length === 1;
      if (!single) {
        const folded = !query && this.foldedWorktreeRepos.has(exactPath(repo));
        const foldHint = folded ? "Expand" : "Collapse";
        rows.push(
          h_flex()
            .id("worktree-repo-" + repo)
            .items_center()
            .gap(5)
            .px(8)
            .py(3)
            .font_bold()
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover))
            .tooltip(
              query
                ? "Right-click for worktree options"
                : `${foldHint} · Right-click for worktree options`,
            )
            .on_mouse_down("right", (_e, cx) => {
              cx.stop_propagation();
              openOverlay({
                mod: "sidebar-prs-menu",
                kind: "popup",
                width: 210,
                height: 80,
                props: { tab: "repository", target: { path: trees[0].path } },
              });
            })
            .when(!query, (el) =>
              el
                .cursor_pointer()
                .on_click((_e, cx) => {
                  if (folded) this.foldedWorktreeRepos.delete(exactPath(repo));
                  else this.foldedWorktreeRepos.add(exactPath(repo));
                  localStorage.setItem(
                    "worktrees.foldedRepos",
                    JSON.stringify([...this.foldedWorktreeRepos]),
                  );
                  cx.notify();
                })
                .child(
                  svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`)
                    .size(11)
                    .flex_none(),
                ),
            )
            .child(div().flex_1().truncate().child(name))
            .child(
              busy
                ? div().text_size(11).child("Removing…")
                : div()
                    .id("cleanup-" + repo)
                    .px(6)
                    .rounded(4)
                    .text_size(11)
                    .text_color(t.muted)
                    .hover((s) => s.bg(t.raised).text_color(t.foreground))
                    .tooltip("Review closed and merged PR worktrees")
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      openOverlay({
                        mod: "sidebar-prs-cleanup",
                        kind: "dialog",
                        width: 650,
                        height: 460,
                        props: {
                          repo,
                          name,
                          trees: trees.filter(
                            (tree) => tree.removable && tree.branch !== "(detached)",
                          ),
                        },
                      });
                    })
                    .child("Clean up…"),
            ),
        );
        if (folded) continue;
      }
      for (const { path, branch, removable } of visible) {
        const removing = jobs.some((j) => exactPath(j.tree.path) === exactPath(path));
        const target = worktreeTarget(path, current, targets?.get(path));
        const git = { name, repo: JSON.stringify([null, repo]), branch };
        const pr = this.prs.get(JSON.stringify([git.repo, branch]))?.pr;
        const prUrl = pr?.headRefName === branch ? pr.url : null;
        const action = removing
          ? exactPath(this.removing) === exactPath(path)
            ? "Removing…"
            : "Queued…"
          : target
            ? "Focus"
            : "Open";
        rows.push(
          this.rowFrame("checkout-" + path, true, path === activePath, t)
            .tooltip(action + " · " + path)
            .when(!removing, (el) =>
              el.on_mouse_down("right", (_e, cx) => {
                cx.stop_propagation();
                openOverlay({
                  mod: "sidebar-prs-menu",
                  kind: "popup",
                  width: 210,
                  height: (prUrl ? 256 : 184) + (single ? 72 : 0) + (removable ? 36 : 0),
                  props: {
                    tab: "checkout",
                    prUrl,
                    target: {
                      path,
                      branch,
                      removable,
                      space: target ?? undefined,
                      topLevel: single,
                    },
                  },
                });
              }),
            )
            .when(!removing, (el) =>
              el
                .cursor_pointer()
                .on_click(() =>
                  target
                    ? run("space.select", { id: target })
                    : run("space.new", { folder: path, machine: "" }),
                ),
            )
            .child(
              this.rowLabel(single ? name : base(path), true, null, t, !single)
                .child(this.gitTail(git, true, base(path), t, true, path, pr))
                .when(removing, (el) =>
                  el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(action)),
                ),
            ),
        );
      }
    }
    return rows.length ? rows : [div().p(8).text_color(t.dim).child("No matching worktrees.")];
  }

  grouped(t, collapsed) {
    const ps = panes();
    const headers = !collapsed && shared("workbench.paneHeaders");
    const jobs = queue();
    const rows = this.spaceRows(ps);
    const draw = (r) => {
      const job = jobs.find((j) => j.check.linked.some((s) => s.id === r.w.id));
      if (job && collapsed)
        return [
          railCell(
            h_flex()
              .w(RAIL_CELL)
              .h(28)
              .mt(2)
              .justify_center()
              .items_center()
              .opacity(0.4)
              .tooltip(`${r.w.name} · queued for removal`)
              .child(badge(r.w.name, this.spaceColor(r.w), t)),
          ),
        ];
      if (job)
        return [
          div()
            .px(8)
            .py(4)
            .text_color(t.dim)
            .truncate()
            .child(
              r.w.name +
                (exactPath(job.tree.path) === exactPath(this.removing)
                  ? " · Removing…"
                  : " · Queued…"),
            ),
        ];
      if (collapsed) return [this.compact(r, t)];
      return [
        this.row(r, t),
        ...(this.spaceFolded.has(r.w.id) ? [] : this.tabRows(r, t, ps, headers)),
      ];
    };
    const drawList = (list) => {
      // The rail has no room for repository names: a short rule separates the groups.
      if (collapsed)
        return this.repoGroups(list).flatMap((group, index) => [
          ...(index ? [railRule(t)] : []),
          ...group.rows.flatMap(draw),
        ]);
      return this.repoGroups(list).flatMap((group) => [
        div()
          .px(8)
          .mt(7)
          .text_size(11)
          .font_bold()
          .text_color(t.muted)
          .tooltip(
            group.key ? JSON.parse(group.key)[1] : "No known repository for the starting folder",
          )
          .child(group.name),
        ...group.rows.flatMap(draw),
      ]);
    };
    const remote = [
      ...new Set([
        ...rows.map((r) => r.w.machine).filter(Boolean),
        ...this.machines.map((m) => m.name),
        ...Object.keys(this.reconnecting),
      ]),
    ].sort();
    const loading = (m) => {
      const layout = machines().find((k) => k.name === m)?.layout;
      return (
        layout === "loading" ||
        (!layout && this.machines.some((k) => k.name === m && k.state === "connected"))
      );
    };
    const loadingRow = (m) =>
      h_flex()
        .id(`machine-loading-${m ?? "local"}`)
        .h(28)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .items_center()
        .when(collapsed, (el) => el.justify_center())
        .text_size(12)
        .text_color(t.dim)
        .child(collapsed ? "…" : "Loading…");
    if (!remote.length) return loading(null) && !rows.length ? [loadingRow(null)] : drawList(rows);
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w?.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find((k) => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`)
        .size(13)
        .flex_none();
      const badge = div()
        .absolute()
        .right(-3)
        .bottom(-2)
        .size(6)
        .rounded(3)
        .border_1()
        .border_color(t.chrome)
        .bg(connected ? t.ansi2 : t.dim);
      const head = h_flex()
        .id(`machine-${m ?? "local"}`)
        .h(26)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .gap(7)
        .items_center()
        .text_size(11)
        .text_color(t.dim)
        .when(collapsed, (el) =>
          el
            .mt(4)
            .w(RAIL_CELL)
            .justify_center()
            .rounded(6)
            .tooltip(
              m
                ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}`
                : "This computer",
            ),
        )
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(!collapsed, (el) =>
          el
            .child(
              svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`)
                .size(11)
                .flex_none(),
            )
            .child(icon),
        )
        .when(collapsed, (el) =>
          el.child(
            div()
              .relative()
              .flex_none()
              .child(icon)
              .when(Boolean(m), (el) => el.child(badge)),
          ),
        )
        .when(!collapsed, (el) =>
          el
            .child(
              div()
                .flex_1()
                .truncate()
                .child(m ?? "This computer"),
            )
            .when(!connected && !rebuilt, (el) =>
              el.child(
                div()
                  .flex_none()
                  .child((machine?.state ?? "asleep").replace(/_/g, " ")),
              ),
            )
            .when(rebuilt, (el) =>
              el.child(
                h_flex()
                  .flex_none()
                  .gap(3)
                  .items_center()
                  .child(
                    div()
                      .max_w(140)
                      .truncate()
                      .child(repair?.error || "rebuilt ·"),
                  )
                  .child(
                    div()
                      .id(`machine-connect-${m}`)
                      .text_color(repair?.error ? t.blocked : t.muted)
                      .hover((s) => s.text_color(t.foreground))
                      .tooltip(
                        repair?.error ||
                          "This machine was rebuilt or replaced. Click to connect to the new one.",
                      )
                      .on_click((_e, cx) => {
                        cx.stop_propagation();
                        this.reconnect(machine, cx);
                      })
                      .child(repair?.busy ? "Connecting…" : "Connect"),
                  ),
              ),
            )
            .when(connected, (el) =>
              el.child(
                div()
                  .id(`machine-add-${m ?? "local"}`)
                  .flex_none()
                  .px(4)
                  .rounded(4)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    run("space.new", { machine: m ?? "" });
                  })
                  .child("+"),
              ),
            )
            .child(
              div()
                .size(6)
                .rounded(3)
                .flex_none()
                .bg(connected ? t.ansi2 : t.dim),
            ),
        );
      const empty = h_flex()
        .id(`machine-new-${m ?? "local"}`)
        .h(28)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .gap(7)
        .items_center()
        .rounded(7)
        .text_size(12)
        .text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, (el) =>
          el
            .w(RAIL_CELL)
            .rounded(6)
            .justify_center()
            .tooltip(`New space on ${m ?? "this computer"}`)
            .child(
              h_flex()
                .size(18)
                .rounded(5)
                .border_1()
                .border_color(t.dim)
                .items_center()
                .justify_center()
                .child(svg("mods/workspace-chrome/plus.svg").size(10)),
            ),
        )
        .when(!collapsed, (el) =>
          el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"),
        );
      if (!collapsed && rebuilt) return [head];
      const cell = collapsed ? railCell : (el) => el;
      return [
        cell(head),
        ...(folded
          ? []
          : mine.length
            ? drawList(mine)
            : [loading(m) ? loadingRow(m) : cell(empty)]),
      ];
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one.
  gitTail(g, tree, name, t, showBranch = false, rowId = name, cachedPr) {
    const raw = g.branch ?? "detached";
    const pr = cachedPr ?? this.prs?.get(JSON.stringify([g.repo, raw]))?.pr;
    const state = pr?.queued
      ? "IN MERGE QUEUE"
      : pr?.state === "OPEN" && pr.isDraft
        ? "DRAFT"
        : pr?.state;
    const tint = {
      "IN MERGE QUEUE": t.ansi3,
      OPEN: t.ansi2,
      DRAFT: t.dim,
      MERGED: t.ansi5,
      CLOSED: t.ansi1,
    }[state];
    const same = (a) => a.toLowerCase() === name.toLowerCase();
    const branch = !showBranch && (same(raw) || raw === "master" || raw === "main") ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_1()
      .min_w(0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(Boolean(tint && pr?.headRefName === raw), (el) =>
        el.child(
          div()
            .flex_none()
            .id("pr-" + JSON.stringify([rowId, g.repo, raw]))
            .px(2)
            .cursor_context_menu()
            .tooltip(`PR #${pr.number} · ${state.toLowerCase()} · Right-click for actions`)
            .child(
              svg(
                pr.queued
                  ? "mods/repo-navigator/merge-queue.svg"
                  : "mods/repo-navigator/pull-request.svg",
              )
                .size(13)
                .text_color(tint),
            ),
        ),
      )
      .when(g.ahead > 0, (el) =>
        el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)),
      )
      .when(g.behind > 0, (el) =>
        el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)),
      );
  }

  rowFrame(id, tree, on, t) {
    return v_flex()
      .relative()
      .id(id)
      .mt(4)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)));
  }

  rowLabel(name, tree, color, t, indent = tree, foldButton = null) {
    return h_flex()
      .gap(9)
      .items_center()
      .when(Boolean(indent), (el) => el.pl(22))
      .when(Boolean(foldButton), (el) => el.child(foldButton))
      .when(Boolean(tree), (el) =>
        el.child(
          svg("mods/workspace-chrome/git-branch.svg").size(15).flex_none().text_color(t.muted),
        ),
      )
      .when(!tree, (el) => el.child(badge(name, color, t)))
      .child(
        div().flex_shrink(0).max_w(150).truncate().font_bold().text_color(t.foreground).child(name),
      );
  }

  spaceFoldButton(w, t) {
    if (!w.tabs?.length) return null;
    return this.foldButton(w.id, this.spaceFolded, "spaces.folded", "space", t);
  }

  foldButton(id, folded, key, label, t) {
    return div()
      .id(`fold-${label}-${id}`)
      .tooltip((folded.has(id) ? "Expand " : "Collapse ") + label)
      .flex_none()
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        folded.has(id) ? folded.delete(id) : folded.add(id);
        localStorage.setItem(key, JSON.stringify([...folded]));
        cx.notify();
      })
      .child(
        svg(`mods/workspace-chrome/chevron-${folded.has(id) ? "right" : "down"}.svg`).size(11),
      );
  }

  row({ w, g, tree, missing }, t) {
    const on = w.active;
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    return this.rowFrame(`space-${w.id}`, tree, on, t)
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w, g))
      .child(
        this.rowLabel(w.name, tree, color, t, tree, this.spaceFoldButton(w, t))
          .when(w.status === "blocked" || w.status === "done", (el) =>
            el.child(div().size(6).rounded(3).flex_none().bg(tone(t, w.status))),
          )
          .when(missing, (el) =>
            el.child(
              div().text_size(11).text_color(t.dim).tooltip(w.folder).child("Folder missing"),
            ),
          )
          .child(g ? this.gitTail(g, tree, w.name, t, false, w.id) : div().flex_1()),
      );
  }

  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const st = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === st) continue;
      this.changed[a.address] = { s: st, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed))
      if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("agents.changed", JSON.stringify(this.changed));
  }

  agentStatus(t, a) {
    if (a.status === "working")
      return svg("mods/workspace-chrome/spinner.svg")
        .size(12)
        .mx(1)
        .flex_none()
        .text_color(t.working)
        .spin(900);
    if (a.status === "blocked")
      return div()
        .size(14)
        .flex_none()
        .rounded(4)
        .bg(t.blocked + "26")
        .text_size(10.5)
        .font_bold()
        .text_color(t.blocked)
        .flex()
        .items_center()
        .justify_center()
        .child("!");
    if (a.status === "idle")
      return div()
        .size(7)
        .mx(3)
        .flex_none()
        .rounded(4)
        .border(1.5)
        .border_color(t.idle ?? t.dim);
    return div()
      .size(7)
      .mx(3)
      .flex_none()
      .rounded(4)
      .bg(a.status === "done" ? t.done : t.dim + "00");
  }

  agentLine(el, a, name, t, spaceName = null) {
    const when = !a.command && this.changed[a.address]?.at;
    const hovered = !a.command && this.hovered === a.address;
    const pin = div()
      .id(`pin-${a.address}`)
      .flex_none()
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(a.pinned ? "Unpin" : "Pin to the top")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: a.address, pinned: !a.pinned });
        this.hovered = null;
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${a.pinned ? "pin-off" : "pin"}.svg`).size(13));
    return el
      .on_hover((on, cx) => {
        if (on) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .when(Boolean(a.program?.icon), (e) =>
        e.child(
          a.program.tint
            ? svg(a.program.icon).size(14).flex_none().text_color(t.foreground)
            : image(a.program.icon).w(14).h(14).flex_none(),
        ),
      )
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(5)
          .items_center()
          .child(div().flex_1().min_w(0).truncate().child(name))
          .when(Boolean(spaceName), (e) =>
            e.child(
              div()
                .min_w(0)
                .max_w(80)
                .truncate()
                .text_right()
                .text_size(11)
                .text_color(t.dim)
                .tooltip(spaceName)
                .child(spaceName),
            ),
          ),
      )
      .when(hovered, (e) => e.child(pin))
      .when(!hovered && Boolean(when), (e) =>
        e.child(
          div()
            .flex_none()
            .text_size(11)
            .text_color(t.dim)
            .child(duration(Date.now() - when)),
        ),
      )
      .child(this.agentStatus(t, a));
  }

  pick(e, w, tab, cx) {
    if (!e.modifiers.platform && !e.modifiers.shift) {
      if (this.picked.size) {
        this.picked.clear();
        cx.notify();
      }
      return false;
    }
    if (this.pickedSpace !== w.id) {
      this.picked.clear();
      this.pickedSpace = w.id;
    }
    const current = w.active ? (w.tabs ?? []).find((x) => x.active) : null;
    if (!this.picked.size && current) this.picked.add(current.id);
    if (this.picked.has(tab.id)) this.picked.delete(tab.id);
    else this.picked.add(tab.id);
    cx.notify();
    return true;
  }

  tabMenu(w, tab) {
    const ids = (w.tabs ?? []).map((x) => x.id).filter((id) => this.picked.has(id));
    if (this.pickedSpace === w.id && ids.length >= 2 && ids.includes(tab.id)) {
      openOverlay({
        mod: "one-sidebar-menu",
        kind: "popup",
        width: 200,
        height: 42,
        props: { ids },
      });
      return;
    }
    const splits = shared("one-sidebar.splits") ?? {};
    const key = panes()
      .filter((p) => p.tab === tab.id && p.terminal)
      .map((p) => p.terminal)
      .sort()
      .join(",");
    if (splits[tab.id] || splits[key]) {
      openOverlay({
        mod: "one-sidebar-menu",
        kind: "popup",
        width: 200,
        height: 72,
        props: { split: tab.id },
      });
      return;
    }
    run("tab.rename", { id: tab.id });
  }

  tabRows({ w }, t, ps, headers, tabIndent = 30) {
    const paneIndent = tabIndent + 22;
    return (w.tabs ?? []).flatMap((tab) => {
      const here = this.byTab.get(tab.id) ?? [];
      const on = w.active && tab.active;
      const picked = this.pickedSpace === w.id && this.picked.has(tab.id);
      const base = h_flex()
        .id(`tab-${tab.id}`)
        .h(26)
        .flex_none()
        .pl(tabIndent)
        .pr(8)
        .gap(7)
        .items_center()
        .rounded(6)
        .text_size(12)
        .cursor_pointer()
        .text_color(on ? t.foreground : t.muted)
        .when(on, (el) => el.bg(t.hover))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .when(picked, (el) => el.bg(t.selected).text_color(t.foreground))
        .on_mouse_down("left", (e) => {
          if (e.click_count === 2 && !e.modifiers.platform && !e.modifiers.shift)
            run("tab.rename", { id: tab.id });
        })
        .on_mouse_down("right", () => this.tabMenu(w, tab));
      const cells = ps.filter((p) => p.tab === tab.id);
      const terms = cells.filter((p) => p.terminal);
      const split = cells.length > 1;
      const name = tab.named ? tab.name : (initialTabName(w, cells, here) ?? tab.name);
      if (!split && here.length === 1) {
        const a = here[0];
        return [
          this.agentLine(
            base.on_click((e, cx) => {
              if (!this.pick(e, w, tab, cx)) run("pane.focus", { pane: a.pane });
            }),
            a,
            name,
            t,
          ),
        ];
      }
      const lead = terms[0];
      const plain = base
        .on_click((e, cx) => {
          if (this.pick(e, w, tab, cx)) return;
          if (!w.active) run("space.select", { id: w.id });
          run("tab.select", { id: tab.id });
        })
        .when(split, (el) =>
          el.child(this.foldButton(tab.id, this.splitFolded, "splits.folded", "split", t)),
        )
        .when(!split && !here.length && Boolean(lead), (el) =>
          el.child(svg("icons/shell.svg").size(14).flex_none().text_color(t.muted)),
        )
        .when(split, (el) => el.child(splitIcon(cells, headers, t)))
        .child(div().flex_1().min_w(0).truncate().child(name))
        .when(Boolean(tab.status), (el) =>
          el.child(div().flex_none().text_color(tone(t, tab.status)).child(glyph(tab.status))),
        );
      if (split && this.splitFolded.has(tab.id)) return [plain];
      const childRow = (id, pane, focused, index) =>
        h_flex()
          .id(id)
          .h(24)
          .flex_none()
          .pl(split ? tabIndent + 7 : paneIndent)
          .pr(8)
          .gap(7)
          .items_center()
          .rounded(6)
          .text_size(12)
          .cursor_pointer()
          .text_color(focused ? t.foreground : t.muted)
          .when(focused, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("pane.focus", { pane }))
          .when(split, (el) =>
            el.child(
              div()
                .relative()
                .w(9)
                .h(24)
                .flex_none()
                .child(
                  div()
                    .absolute()
                    .top(0)
                    .left(0)
                    .w(1)
                    .h(index === cells.length - 1 ? 12 : 24)
                    .bg(t.border),
                )
                .child(div().absolute().top(12).left(0).w(9).h(1).bg(t.border)),
            ),
          );
      const agentRow = (a, p, i) =>
        this.agentLine(
          childRow("ag-" + a.address, a.pane, a.focused, i),
          a,
          withFolder(agentName(a), p, w),
          t,
        );
      const subs = split
        ? cells.map((p, i) => {
            const a = here.find((a) => a.pane === p.pane);
            if (a) return agentRow(a, p, i);
            const dir = p.cwd?.split(/[\\/]/).filter(Boolean).pop();
            const label =
              p.name || (p.terminal ? (dir ? "Shell · " + dir : "Shell") : p.title || p.mod);
            return childRow("pane-" + p.pane, p.pane, p.focused, i)
              .when(Boolean(p.terminal), (el) =>
                el.child(svg("icons/shell.svg").size(14).flex_none().text_color(t.muted)),
              )
              .child(div().min_w(0).truncate().child(label));
          })
        : here.map((a, i) =>
            agentRow(
              a,
              terms.find((p) => p.pane === a.pane),
              i,
            ),
          );
      return [plain, ...subs];
    });
  }

  attentionSections(t) {
    const pinned = this.ags.filter((a) => a.pinned);
    const waiting = this.ags
      .filter((a) => !a.pinned && (a.status === "blocked" || a.status === "done"))
      .sort(
        (x, y) =>
          (y.status === "blocked") - (x.status === "blocked") ||
          (this.changed[y.address]?.at ?? 0) - (this.changed[x.address]?.at ?? 0),
      );
    const working = this.working;
    return [
      { label: "Pinned", color: t.dim, agents: pinned },
      { label: "Needs you", color: t.blocked, agents: waiting },
      { label: "In progress", color: t.working, agents: working },
    ].filter((section) => section.agents.length);
  }

  attention(t) {
    const head = (label, color) =>
      h_flex()
        .h(24)
        .flex_none()
        .px(8)
        .items_center()
        .text_size(11.5)
        .text_color(color)
        .child(label);
    const line = (a, section) =>
      this.agentLine(
        h_flex()
          .id(`${section}-${a.address}`)
          .h(28)
          .flex_none()
          .px(8)
          .gap(9)
          .items_center()
          .rounded(8)
          .text_size(13)
          .cursor_pointer()
          .text_color(t.foreground)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .on_mouse_down("left", (e) => {
            if (e.click_count === 2) run("pane.rename", { pane: a.pane });
          })
          .on_mouse_down("right", () => run("pane.rename", { pane: a.pane })),
        a,
        agentName(a),
        t,
        a.space_name,
      );
    const sections = this.attentionSections(t);
    if (!sections.length) return [];
    return [
      ...sections.flatMap(({ label, color, agents }) => [
        head(label, color),
        ...agents.map((a) => line(a, label)),
      ]),
      div().h(1).mx(8).my(6).flex_none().bg(t.border),
    ];
  }

  // The rail's version of the attention list: one agent icon per row, its status in the corner.
  railAttention(t) {
    const sections = this.attentionSections(t);
    if (!sections.length) return [];
    return [
      ...sections.flatMap(({ label, agents }) =>
        agents.map((a) =>
          railCell(
            h_flex()
              .id(`rail-${label}-${a.address}`)
              .w(RAIL_CELL)
              .h(28)
              .mt(2)
              .rounded(6)
              .justify_center()
              .items_center()
              .cursor_pointer()
              .when(a.focused, (el) => el.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .tooltip(`${agentName(a)} · ${a.space_name} · ${label.toLowerCase()}`)
              .on_click(() => run("pane.focus", { pane: a.pane }))
              .child(
                div().relative().flex_none().child(agentIcon(a, t)).child(railStatus(a.status, t)),
              ),
          ),
        ),
      ),
      railRule(t),
    ];
  }

  spaceColor(w) {
    return (shared("space.colors") ?? {})[w.id] ?? "ansi6";
  }

  // The same avatar as the full row, so a space looks alike in both widths.
  compact({ w, g, missing }, t) {
    const branch = g?.branch && g.branch !== w.name ? g.branch : null;
    const needsYou = w.status === "blocked" || w.status === "done";
    const tip = [w.name, branch, missing && "folder missing", needsYou && w.status]
      .filter(Boolean)
      .join(" · ");
    return railCell(
      h_flex()
        .id(`space-${w.id}`)
        .relative()
        .w(RAIL_CELL)
        .h(28)
        .mt(2)
        .rounded(6)
        .justify_center()
        .items_center()
        .cursor_pointer()
        .tooltip(tip)
        .when(w.active, (el) => el.bg(t.selected))
        .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => run("space.select", { id: w.id }))
        .on_mouse_down("right", () => this.menu(w, g))
        .when(w.active, (el) =>
          el.child(div().absolute().left(0).top(7).w(2).h(14).rounded(1).bg(t.foreground)),
        )
        .child(
          div()
            .relative()
            .flex_none()
            .when(Boolean(missing), (el) => el.opacity(0.5))
            .child(badge(w.name, this.spaceColor(w), t))
            .when(needsYou, (el) => el.child(railStatus(w.status, t))),
        ),
    );
  }

  trackClosed() {
    const owners = new Map();
    for (const space of spaces()) {
      for (const tab of space.tabs) owners.set(tab.id, { space, tab });
    }
    const current = new Map();
    for (const p of panes()) {
      const owner = owners.get(p.tab);
      if (!owner || !p.terminal) continue;
      const { space, tab } = owner;
      const folder = p.cwd || this.previousTerminals.get(p.terminal)?.folder || space.folder;
      current.set(p.terminal, {
        space: space.id,
        machine: space.machine ?? "",
        ...(folder && { folder }),
        ...(tab.named && { name: tab.name }),
      });
    }
    for (const [id, entry] of this.previousTerminals) {
      if (current.has(id)) continue;
      // An offline machine has not reported any closures.
      if (machines().some((m) => (m.name ?? "") === entry.machine && m.layout !== "ready")) {
        current.set(id, entry);
      } else {
        this.closedTerminals.push(entry);
      }
    }
    this.closedTerminals = this.closedTerminals.slice(-32);
    this.previousTerminals = current;
  }

  render() {
    if (this.branchPicker) return this.branchPicker.render();
    this.trackClosed();
    this.rememberPane();
    const t = theme();
    const collapsed = narrow();

    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map((p) => p.id));
    const kept = Object.fromEntries(
      Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)),
    );
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[p.id] = palette.reduce((best, c) => (uses(c) < uses(best) ? c : best));
      changed = true;
    }

    if (changed) setShared("space.colors", kept);
    this.ags = agents();
    this.track(this.ags, Date.now());
    this.byTab = new Map();
    for (const a of this.ags) this.byTab.set(a.tab, [...(this.byTab.get(a.tab) ?? []), a]);
    const ps = panes();
    const live = terminals();
    this.working = [...inProgressAgents(this.ags, live), ...commandActivity(live, ps, sp)];
    if (!checking()) {
      for (const space of sp)
        for (const tab of space.tabs ?? []) {
          if (tab.named) continue;
          const name = initialTabName(
            space,
            ps.filter((p) => p.tab === tab.id),
            this.byTab.get(tab.id) ?? [],
          );
          if (name) run("tab.rename", { id: tab.id, name });
        }
    }
    this.tabById = new Map(sp.flatMap((x) => x.tabs ?? []).map((x) => [x.id, x]));
    for (const id of this.picked) if (!this.tabById.has(id)) this.picked.delete(id);
    setAgentOrder(
      [
        ...this.ags.filter((a) => a.pinned),
        ...sp
          .flatMap((x) => (x.tabs ?? []).flatMap((x) => this.byTab.get(x.id) ?? []))
          .filter((a) => !a.pinned),
      ].map((a) => a.address),
    );
    // The stock header leaves room for the macOS window buttons outside full screen.
    const hostWindow = window();
    const showSearchBelowHeader =
      !collapsed &&
      hostWindow?.platform === "macos" &&
      !hostWindow.fullscreen &&
      find(layout(), "sidebar-top")?.content?.mod === "sheet-side";
    const spacePanel = v_flex()
      .id("repo-navigator-spaces")
      .when(hostWindow?.platform === "windows", (el) =>
        el
          // Capture side presses over terminals before the pane under the pointer takes focus.
          .on_mouse_down_out((event, cx) => this.onHistoryPress(event, cx))
          .on_mouse_down("back", (event, cx) => this.onHistoryPress(event, cx))
          .on_mouse_down("forward", (event, cx) => this.onHistoryPress(event, cx)),
      )
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(13)
      .when(showSearchBelowHeader, (el) =>
        el.child(
          h_flex()
            .id("spaces-search")
            .h(28)
            .mx(8)
            .px(9)
            .gap(8)
            .flex_none()
            .items_center()
            .rounded(7)
            .bg(t.hover)
            .text_color(t.dim)
            .cursor_pointer()
            .hover((s) => s.bg(t.selected).text_color(t.foreground))
            .on_click(() => run("app.palette"))
            .child(image("frame/welcome/herdr.png").size(16).rounded(4))
            .child("Search or run"),
        ),
      )
      .child(
        h_flex()
          .h(31)
          .pl(16)
          .pr(10)
          .items_center()
          .justify_between()
          .text_size(11.5)
          .text_color(t.dim)
          .when(collapsed, (el) => el.pl(0).pr(0).justify_center())
          .when(!collapsed, (el) => el.child("Spaces"))
          .child(
            h_flex()
              .id("space-new")
              .h(26)
              .px(3)
              .flex_none()
              .items_center()
              .justify_center()
              .rounded(6)
              .tooltip("Create a space")
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() =>
                openOverlay({
                  mod: "sidebar-prs-menu",
                  kind: "popup",
                  width: 230,
                  height: 76,
                  props: { tab: "new-space" },
                }),
              )
              .child(svg("mods/workspace-chrome/plus.svg").size(14))
              .when(!collapsed, (el) => el.child(div().text_size(10).child("▾"))),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .px(collapsed ? 0 : 8)
          .pb(14)
          .overflow_y_scrollbar()
          .mode("always")
          .children([
            ...(collapsed ? this.railAttention(t) : this.attention(t)),
            ...this.grouped(t, collapsed),
          ]),
      );
    if (collapsed) return spacePanel;
    const trees = v_flex()
      .id("worktrees-panel")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(13)
      .border_t(1)
      .border_color(t.border)
      .child(this.worktreeHeader(t))
      .child(
        v_flex()
          .id("worktrees-list")
          .flex_1()
          .min_h(0)
          .px(8)
          .pb(6)
          .track_scroll(this.worktreeScroll)
          .overflow_y_scrollbar()
          .children(this.worktreePicker(t)),
      );
    return v_resizable("sidebar-spaces-worktrees")
      .size_full()
      .child(resizable_panel().size_range(80).child(spacePanel))
      .child(
        resizable_panel()
          .size(Number(localStorage.getItem("worktrees.height")) || 218)
          .size_range(60)
          .child(trees),
      )
      .on_resize(([, height]) => {
        if (height >= 60) localStorage.setItem("worktrees.height", String(height));
      });
  }
}
