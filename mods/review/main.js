// Review dialog: paste links, adjust the prompt, pick a space, start a review agent.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, exec, home, appHome, readTextFile, pickFolder } from "herdr";
import { parseInput, composeTask, recognize, takeLinks } from "./links.js";

const NEW = "new";
const MODELS = [[null, "default"], ["fable", "Fable"], ["opus", "Opus"], ["sonnet", "Sonnet"]];
const EFFORTS = [[null, "default"], ["low", "low"], ["medium", "med"], ["high", "high"], ["xhigh", "xhigh"], ["max", "max"]];
const ICON = {
  "github-pr": "github", "github-issue": "github", "github-commit": "github", "github-file": "github",
  jira: "jira", confluence: "confluence", "claude-artifact": "artifact", notion: "notion",
  "google-doc": "google", linear: "linear", slack: "slack", link: "link",
};
const icon = (name) => `mods/review/icons/${name}.svg`;
const THRESHOLDS = [["critical", "critical"], ["high", "high+"], ["medium", "medium+"], ["low", "low+"], ["nit", "all"]];

const load = (key, fallback) => {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
};
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
// Theme colors are #rrggbb; add an alpha byte.
const alpha = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? c + Math.round(a * 255).toString(16).padStart(2, "0") : c);
const tilde = (p) => (p && p.startsWith(home()) ? `~${p.slice(home().length)}` : p);

// A local clone of owner/repo under ~/git/<any>/<repo>, matched by its origin remote.
const FIND = 'for d in "$HOME"/git/*/"$1"; do u=$(git -C "$d" remote get-url origin 2>/dev/null) || continue; '
  + 'case "$(printf %s "$u" | tr A-Z a-z)" in *[/:]"$2"|*[/:]"$2".git) printf %s "$d"; exit 0;; esac; done; exit 1';
async function findCheckout({ owner, repo }) {
  const r = await exec("sh", ["-c", FIND, "sh", repo, `${owner}/${repo}`.toLowerCase()]);
  return r.code === 0 && r.stdout ? r.stdout : null;
}

export default class Review extends View {
  init(_props, cx) {
    this.links = TextareaState.new({ placeholder: "Paste links (PR, Jira task, design) or notes…", rows: 2 });
    this.links.set_auto_grow(2, 6);
    this.prompt = TextareaState.new({ value: "", rows: 9 });
    this.items = []; // recognized links, shown as chips
    this.typed = "";
    this.checkouts = {}; // "owner/repo" -> path | null, once looked up
    this.links.on("change", (_e, cx) => this.changed(cx));
    this.linksFocused = true;
    this.links.on("focus", (_e, cx) => { this.linksFocused = true; cx.notify(); });
    this.links.on("blur", (_e, cx) => { this.linksFocused = false; cx.notify(); });
    this.prompt.on("change", (_e, cx) => cx.notify());
    // The textareas swallow ⌘↵ before the root key handler; they report it as a secondary submit.
    for (const box of [this.links, this.prompt]) box.on("submit", (e, cx) => { if (e.secondary) this.start(cx); });
    this.follow = load("follow", false);
    this.auto = load("autoComment", false);
    this.threshold = load("threshold", "high");
    this.defaultSpace = load("defaultSpace", null);
    this.model = load("model", null);
    this.effort = load("effort", null);
    this.target = spaces().some((s) => s.id === this.defaultSpace) ? this.defaultSpace : NEW;
    this.editingPrompt = false;
    this.pickingSpace = false;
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

  changed(cx) {
    const text = this.links.value();
    const { urls, rest } = takeLinks(text, text.length - this.typed.length > 1);
    for (const url of urls) if (!this.items.some((l) => l.url === url)) this.items.push({ url, ...recognize(url) });
    if (urls.length) this.links.set_value(rest);
    this.typed = this.links.value();
    this.error = "";
    this.lookup(cx);
    cx.notify();
  }

  remove(url, cx) {
    this.items = this.items.filter((l) => l.url !== url);
    this.links.focus();
    cx.notify();
  }

  // Chips plus any link still being typed; the rest of the box is notes.
  input() {
    const { links, notes } = parseInput(this.links.value());
    return { links: [...this.items, ...links.filter((l) => !this.items.some((i) => i.url === l.url))], notes };
  }

  pr() {
    return this.input().links.find((l) => l.kind === "github-pr");
  }

  lookup(cx) {
    const pr = this.pr();
    const key = pr && `${pr.repo.owner}/${pr.repo.repo}`;
    if (!key || key in this.checkouts) return;
    this.checkouts[key] = undefined;
    cx.spawn(async (cx) => {
      this.checkouts[key] = await findCheckout(pr.repo).catch(() => null);
      cx.notify();
    });
  }

  checkout() {
    const pr = this.pr();
    return pr ? this.checkouts[`${pr.repo.owner}/${pr.repo.repo}`] : undefined;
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
    const { links, notes } = this.input();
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
        const argv = ["claude", ...(this.model ? ["--model", this.model] : []), ...(this.effort ? ["--effort", this.effort] : [])];
        if (target) {
          run("tab.new", { space: target.id, name: tab, argv, task, ...(checkout && !target.machine ? { folder: checkout } : {}) });
        } else {
          const folder = checkout ?? (pr ? await pickFolder({ prompt: `Where is ${pr.repo.owner}/${pr.repo.repo} checked out?` }) : home());
          if (!folder) { this.busy = false; return cx.notify(); }
          run("space.new", { folder, tab, argv, task, machine: "" });
        }
        this.dismiss();
      } catch (error) {
        this.busy = false;
        this.error = String(error);
        cx.notify();
      }
    });
  }

  // Where a new space would open, for the space picker.
  newSpaceHint() {
    if (!this.pr()) return "in ~";
    const c = this.checkout();
    return c === undefined ? "" : c ? `in ${tilde(c)}` : "asks for a folder";
  }

  spaceName(id) {
    return id === NEW ? "New space" : spaces().find((s) => s.id === id)?.name ?? "New space";
  }

  // --- pieces ---

  toggle(on, enabled) {
    const t = theme();
    return div().w(28).h(16).flex_none().rounded(8).p(2).flex().bg(on && enabled ? t.accent : t.input)
      .when(on && enabled, (el) => el.justify_end())
      .child(div().w(12).h(12).rounded(6).bg(on && enabled ? t.accent_foreground : t.background));
  }

  chip(l, i) {
    const t = theme();
    return h_flex().id(`chip-${i}`).flex_none().gap(6).px(9).h(24).items_center().rounded(12).bg(t.raised).border(1).border_color(t.border)
      .tooltip(l.url)
      .child(svg(icon(ICON[l.kind] ?? "link")).size(13).flex_none().text_color(t.foreground))
      .child(div().text_size(11).text_color(t.dim).child(l.label))
      .child(div().max_w(220).truncate().text_size(12).text_color(t.foreground).child(l.name))
      .child(div().id(`chip-x-${i}`).ml(2).text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.remove(l.url, cx); }).child("×"));
  }

  linksBox() {
    const t = theme();
    const links = this.items;
    return v_flex().gap(8).p(10).rounded(8).border(1).bg(t.background)
      .border_color(this.linksFocused ? t.accent : t.input)
      .when(links.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).children(links.map((l, i) => this.chip(l, i)))))
      .child(Textarea.new(this.links).w_full().text_color(t.foreground));
  }

  promptRow() {
    const t = theme();
    const edited = this.defaultPrompt !== undefined && this.prompt.value() !== this.defaultPrompt;
    const action = (id, text, onClick) => div().id(id).text_size(11.5).text_color(t.muted).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onClick(cx)).child(text);
    return v_flex().gap(8)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(11.5).font_semibold().text_color(t.muted).child("Prompt"))
        .child(div().text_size(11).text_color(edited ? t.accent : t.dim).child(edited ? "edited for this review" : "default · 5 steps"))
        .child(div().flex_1())
        .when(edited, (el) => el.child(action("reset", "Reset", (cx) => { this.prompt.set_value(this.defaultPrompt); cx.notify(); })))
        .child(action("edit", this.editingPrompt ? "Hide ▾" : "Edit ▸", (cx) => {
          this.editingPrompt = !this.editingPrompt;
          if (this.editingPrompt) this.prompt.focus(); else this.links.focus();
          cx.notify();
        })))
      .when(this.editingPrompt, (el) => el.child(
        Textarea.new(this.prompt).w_full().px(11).py(8).rounded(8).border(1).border_color(t.input).bg(t.background).text_color(t.foreground).text_size(12.5)));
  }

  optionsPanel() {
    const t = theme();
    const pr = Boolean(this.pr());
    const line = (id, on, label, hint, onClick, right) => h_flex().id(id).gap(8).items_center().h(26)
      .child(h_flex().gap(8).items_center().when(pr, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx)))
        .child(this.toggle(on, pr)).child(div().text_color(t.foreground).child(label)))
      .child(div().flex_1())
      .child(right ?? div().text_size(11.5).text_color(t.dim).child(hint));
    const segmented = this.segmented("sev", THRESHOLDS, "threshold", pr && this.auto).when(!this.auto, (el) => el.opacity(0.45));
    return v_flex().gap(8).p(12).rounded(8).border(1).border_color(t.border).bg(t.background)
      .when(!pr, (el) => el.opacity(0.55))
      .child(line("follow", this.follow, "Follow PR", "re-review new commits", (cx) => this.set("follow", !this.follow, cx)))
      .child(line("auto", this.auto, "Auto comment", "", (cx) => this.set("autoComment", !this.auto, cx), segmented))
      .when(!pr, (el) => el.child(div().text_size(11).text_color(t.dim).child("Paste a GitHub PR link to use these.")));
  }

  segmented(id, options, key, enabled) {
    const t = theme();
    return h_flex().p(2).rounded(7).border(1).border_color(t.border).bg(t.background)
      .children(options.map(([value, text]) => div().id(`${id}-${value ?? "default"}`).px(8).h(20).flex().items_center().rounded(5).text_size(11)
        .when(this[key] === value, (el) => el.bg(t.selected).text_color(t.foreground))
        .when(this[key] !== value, (el) => el.text_color(t.muted))
        .when(enabled, (el) => el.cursor_pointer().on_click((_e, cx) => this.set(key, value, cx)))
        .child(text)));
  }

  agentPanel() {
    const t = theme();
    const row = (label, picker) => h_flex().gap(8).items_center().h(26)
      .child(div().flex_1().text_color(t.foreground).child(label)).child(picker);
    return v_flex().gap(8).p(12).rounded(8).border(1).border_color(t.border).bg(t.background)
      .child(row("Model", this.segmented("model", MODELS, "model", true)))
      .child(row("Effort", this.segmented("effort", EFFORTS, "effort", true)));
  }

  spacePicker() {
    const t = theme();
    const hint = (id) => (id === NEW ? this.newSpaceHint() : [spaces().find((s) => s.id === id)?.machine, spaces().find((s) => s.id === id)?.branch].filter(Boolean).join(" · "));
    const field = h_flex().id("space-field").w(300).h(30).px(10).gap(8).items_center().rounded(7).border(1)
      .border_color(this.pickingSpace ? t.accent : t.input).bg(t.background).cursor_pointer()
      .on_click((_e, cx) => { this.pickingSpace = !this.pickingSpace; cx.notify(); })
      .child(div().flex_none().text_color(t.foreground).child(this.target === NEW ? "＋ New space" : this.spaceName(this.target)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(hint(this.target)))
      .child(div().flex_none().text_color(t.dim).child(this.pickingSpace ? "⌃" : "⌄"));
    const option = (id, name) => {
      const on = this.target === id;
      return h_flex().id(`space-${id}`).flex_none().h(28).px(10).gap(8).items_center().rounded(6).cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { this.target = id; this.pickingSpace = false; this.error = ""; cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(name))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(hint(id)))
        .when((id === NEW && !this.defaultSpace) || id === this.defaultSpace, (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("★")));
    };
    return v_flex().gap(6)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(11.5).font_semibold().text_color(t.muted).child("Space"))
        .child(field))
      .when(this.pickingSpace, (el) => el.child(
        div().relative().h(Math.min(7, spaces().length + 1) * 28 + 10).rounded(8).border(1).border_color(t.border).bg(t.background)
          .child(v_flex().id("spaces").size_full().p(4).overflow_y_scroll()
            .child(option(NEW, "＋ New space"))
            .children(spaces().map((s) => option(s.id, s.name))))
          .child(Scrollbar.vertical("spaces").absolute().inset_0())));
  }

  footer() {
    const t = theme();
    const ready = !this.busy && this.input().links.length > 0;
    const current = this.target === NEW ? null : this.target;
    const isDefault = current === (this.defaultSpace && spaces().some((s) => s.id === this.defaultSpace) ? this.defaultSpace : null);
    return h_flex().px(18).py(12).gap(10).items_center().border_t(1).border_color(t.border).bg(alpha("#000000", 0.12))
      .child(div().id("default").flex_1().min_w(0).truncate().text_size(11.5)
        .when(isDefault, (el) => el.text_color(t.dim).child(`★ default space: ${this.spaceName(this.target)}`))
        .when(!isDefault, (el) => el.text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.set("defaultSpace", current, cx))
          .child(`☆ make ${this.spaceName(this.target)} the default`)))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(div().id("cancel").px(12).h(30).flex().items_center().rounded(7).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.dismiss()).child("Cancel"))
      .child(h_flex().id("start").px(14).h(30).gap(8).items_center().rounded(7).font_semibold().bg(t.solid).text_color(t.solid_foreground)
        .when(ready, (el) => el.cursor_pointer().hover((s) => s.opacity(0.9)).on_click((_e, cx) => this.start(cx)))
        .when(!ready, (el) => el.opacity(0.5))
        .child(this.busy ? "Starting…" : "Start Review")
        .child(div().px(4).rounded(4).border(1).border_color(alpha(t.solid_foreground, 0.25)).text_size(10.5).font_normal().child("⌘↵")));
  }

  render(cx) {
    const t = theme();
    return v_flex().id("review").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().bg(t.popover).text_size(13)
      .child(h_flex().px(18).pt(16).pb(12).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().w(28).h(28).flex_none().rounded(8).flex().items_center().justify_center().bg(alpha(t.accent, 0.15))
          .child(svg(icon("review")).size(16).text_color(t.accent)))
        .child(v_flex()
          .child(div().font_semibold().text_size(14).text_color(t.foreground).child("Start a review"))
          .child(div().text_size(11.5).text_color(t.dim).child("Paste the PR and its context"))))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("body").size_full().overflow_y_scroll().px(18).py(14).gap(14)
          .child(this.linksBox())
          .child(this.promptRow())
          .child(this.optionsPanel())
          .child(this.agentPanel())
          .child(this.spacePicker()))
        .child(Scrollbar.vertical("body").absolute().inset_0()))
      .child(this.footer());
  }
}
