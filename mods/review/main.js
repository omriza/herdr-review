// Review dialog: paste links, adjust the prompt, pick a space, start a review agent.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, exec, home, appHome, readTextFile, pickFolder } from "herdr";
import { parseInput, composeTask, hasPR, SEVERITIES } from "./links.js";

const NEW = "new";
const AGENT = ["claude"];
const ICON = {
  "github-pr": "github", "github-issue": "github", "github-commit": "github", "github-file": "github",
  jira: "jira", confluence: "confluence", "claude-artifact": "artifact", notion: "notion",
  "google-doc": "google", linear: "linear", slack: "slack", link: "link",
};
const icon = (kind) => `mods/review/icons/${ICON[kind] ?? "link"}.svg`;

const load = (key, fallback) => {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
};
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

// A local clone of owner/repo under ~/git/<any>/<repo>, matched by its origin remote.
const FIND = 'for d in "$HOME"/git/*/"$1"; do u=$(git -C "$d" remote get-url origin 2>/dev/null) || continue; '
  + 'case "$(printf %s "$u" | tr A-Z a-z)" in *[/:]"$2"|*[/:]"$2".git) printf %s "$d"; exit 0;; esac; done; exit 1';
async function findCheckout({ owner, repo }) {
  const r = await exec("sh", ["-c", FIND, "sh", repo, `${owner}/${repo}`.toLowerCase()]);
  return r.code === 0 && r.stdout ? r.stdout : null;
}

export default class Review extends View {
  init(_props, cx) {
    this.links = TextareaState.new({ placeholder: "Paste the PR, Jira task, design… (any links, any separator)", rows: 3 });
    this.prompt = TextareaState.new({ value: "", rows: 8 });
    this.links.on("change", (_e, cx) => { this.parsed = parseInput(this.links.value()); this.error = ""; cx.notify(); });
    this.parsed = { links: [], notes: "" };
    this.follow = load("follow", false);
    this.auto = load("autoComment", false);
    this.threshold = load("threshold", "high");
    this.defaultSpace = load("defaultSpace", null);
    this.target = spaces().some((s) => s.id === this.defaultSpace) ? this.defaultSpace : NEW;
    this.error = "";
    this.busy = false;
    this.handle = cx.focus_handle();
    this.links.focus();
    cx.spawn(async (cx) => {
      this.defaultPrompt = (await readTextFile(`${appHome()}/mods/review/prompt.md`)) ?? "";
      this.prompt.set_value(this.defaultPrompt);
      cx.notify();
    });
  }

  close() {
    this.links.release();
    this.prompt.release();
  }

  dismiss() {
    closeOverlay(props()?.overlay);
  }

  set(key, value, cx) {
    this[key === "autoComment" ? "auto" : key] = value;
    save(key, value);
    cx.notify();
  }

  key(e, cx) {
    if (e.key === "enter" && e.modifiers.platform) {
      cx.stop_propagation();
      this.start(cx);
    }
  }

  start(cx) {
    if (this.busy) return;
    const { links, notes } = parseInput(this.links.value());
    if (!links.length) { this.error = "Paste at least one link."; return cx.notify(); }
    const target = this.target === NEW ? null : spaces().find((s) => s.id === this.target);
    if (this.target !== NEW && !target) { this.error = "That space is gone. Pick another."; this.target = NEW; return cx.notify(); }
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const pr = links.find((l) => l.kind === "github-pr");
        const tab = `review ${(pr ?? links[0]).name}`;
        const task = composeTask(this.prompt.value(), { links, notes, autoComment: this.auto, threshold: this.threshold, follow: this.follow });
        const checkout = pr ? await findCheckout(pr.repo) : null;
        if (target) {
          run("tab.new", { space: target.id, name: tab, argv: AGENT, task, ...(checkout && !target.machine ? { folder: checkout } : {}) });
        } else {
          const folder = checkout ?? (pr ? await pickFolder({ prompt: `Where is ${pr.repo.owner}/${pr.repo.repo} checked out?` }) : home());
          if (!folder) { this.busy = false; return cx.notify(); }
          run("space.new", { folder, tab, argv: AGENT, task, machine: "" });
        }
        this.dismiss();
      } catch (error) {
        this.busy = false;
        this.error = String(error);
        cx.notify();
      }
    });
  }

  toggle(id, on, enabled, label, onClick) {
    const t = theme();
    return h_flex().id(id).gap(8).items_center()
      .when(enabled, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx)))
      .when(!enabled, (el) => el.opacity(0.45))
      .child(div().w(28).h(16).rounded(8).p(2).flex().bg(on ? t.accent : t.input)
        .when(on, (el) => el.justify_end())
        .child(div().w(12).h(12).rounded(6).bg(on ? t.accent_foreground : t.background)))
      .child(div().text_color(t.foreground).child(label));
  }

  chip(l, i) {
    const t = theme();
    return h_flex().id(`chip-${i}`).gap(6).px(8).h(24).items_center().rounded(12).bg(t.raised).border(1).border_color(t.border)
      .tooltip(l.url)
      .child(svg(icon(l.kind)).size(13).flex_none().text_color(t.foreground))
      .child(div().text_size(11).text_color(t.dim).child(l.label))
      .child(div().max_w(220).truncate().text_color(t.foreground).child(l.name));
  }

  spaceRow(id, name, detail) {
    const t = theme();
    const on = this.target === id;
    const isDefault = id === NEW ? !spaces().some((s) => s.id === this.defaultSpace) : this.defaultSpace === id;
    return h_flex().id(`space-${id}`).flex_none().h(30).px(10).gap(8).items_center().rounded(6).cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.target = id; this.error = ""; cx.notify(); })
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(name))
      .when(Boolean(detail), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(detail)))
      .when(isDefault, (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("default")))
      .when(on && !isDefault, (el) => el.child(
        div().id(`default-${id}`).flex_none().text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.set("defaultSpace", id === NEW ? null : id, cx); })
          .child("set as default")));
  }

  render(cx) {
    const t = theme();
    const { links } = this.parsed;
    const pr = hasPR(links);
    const label = (text) => div().text_size(11).font_semibold().text_color(t.muted).child(text.toUpperCase());
    const field = (state) => Textarea.new(state).w_full().px(10).py(6).rounded(6).border(1).border_color(t.input).bg(t.background).text_color(t.foreground);
    const list = spaces();
    return v_flex().id("review").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(16).gap(12).bg(t.popover).text_size(13)
      .child(div().font_semibold().text_size(14).text_color(t.foreground).child("Start a review"))
      .child(v_flex().gap(6)
        .child(label("Links"))
        .child(field(this.links))
        .when(links.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).children(links.map((l, i) => this.chip(l, i))))))
      .child(v_flex().gap(6)
        .child(h_flex().justify_between()
          .child(label("Prompt"))
          .when(this.defaultPrompt !== undefined && this.prompt.value() !== this.defaultPrompt, (el) => el.child(
            div().id("reset").text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
              .on_click((_e, cx) => { this.prompt.set_value(this.defaultPrompt); cx.notify(); })
              .child("reset to default"))))
        .child(field(this.prompt)))
      .child(v_flex().gap(8)
        .child(h_flex().gap(16).items_center()
          .child(this.toggle("follow", pr && this.follow, pr, "Follow PR", (cx) => this.set("follow", !this.follow, cx)))
          .child(this.toggle("auto", pr && this.auto, pr, "Auto comment", (cx) => this.set("autoComment", !this.auto, cx)))
          .when(pr && this.auto, (el) => el.child(h_flex().gap(4).items_center()
            .child(div().text_size(11).text_color(t.dim).mr(2).child("≥"))
            .children(SEVERITIES.map((s) => div().id(`sev-${s}`).px(7).h(20).flex().items_center().rounded(10).text_size(11).cursor_pointer()
              .bg(this.threshold === s ? t.accent : t.raised).text_color(this.threshold === s ? t.accent_foreground : t.muted)
              .on_click((_e, cx) => this.set("threshold", s, cx))
              .child(s))))))
        .when(!pr, (el) => el.child(div().text_size(11).text_color(t.dim).child("Follow PR and Auto comment need a GitHub PR link."))))
      .child(v_flex().gap(6).flex_1().min_h(0)
        .child(label("Space"))
        .child(div().relative().flex_1().min_h(130)
          .child(v_flex().id("spaces").size_full().overflow_y_scroll()
            .child(this.spaceRow(NEW, "New space", pr ? "in the PR's repo" : ""))
            .children(list.map((s) => this.spaceRow(s.id, s.name, [s.machine, s.branch].filter(Boolean).join(" · ")))))
          .child(Scrollbar.vertical("spaces").absolute().inset_0())))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(h_flex().justify_end().gap(12).items_center()
        .child(div().text_size(11).text_color(t.dim).child("⌘↵ start · esc close"))
        .child(div().id("start").px(14).h(30).flex().items_center().rounded(6).font_semibold()
          .bg(t.solid).text_color(t.solid_foreground)
          .when(!this.busy && links.length > 0, (el) => el.cursor_pointer().hover((s) => s.opacity(0.9)).on_click((_e, cx) => this.start(cx)))
          .when(this.busy || links.length === 0, (el) => el.opacity(0.5))
          .child(this.busy ? "Starting…" : "Start Review")));
  }
}
