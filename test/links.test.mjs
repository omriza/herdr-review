import { test } from "node:test";
import assert from "node:assert/strict";
import { recognize, parseInput, composeTask, hasPR, SEVERITIES } from "../mods/review/links.js";

const kind = (url) => recognize(url).kind;

test("recognizes each known source", () => {
  assert.deepEqual(recognize("https://github.com/acme/lumen/pull/812"),
    { kind: "github-pr", label: "PR", name: "lumen #812", repo: { owner: "acme", repo: "lumen" } });
  assert.equal(recognize("https://github.com/o/r/issues/5").name, "r #5");
  assert.equal(kind("https://github.com/o/r/issues/5"), "github-issue");
  assert.equal(recognize("https://github.com/o/r/commit/abcdef1234567").name, "r @abcdef1");
  assert.equal(recognize("https://github.com/o/r/blob/main/src/app.ts").name, "app.ts");
  assert.equal(recognize("https://acme.atlassian.net/browse/ENG-42").name, "ENG-42");
  assert.equal(kind("https://acme.atlassian.net/browse/ENG-42"), "jira");
  assert.equal(recognize("https://x.atlassian.net/jira/software/projects/LP/boards/1?selectedIssue=LP-9").name, "LP-9");
  assert.equal(kind("https://x.atlassian.net/wiki/spaces/ENG/pages/123/Stream+guard+design"), "confluence");
  assert.equal(recognize("https://x.atlassian.net/wiki/spaces/ENG/pages/123/Stream+guard+design").name, "Stream guard design");
  assert.equal(kind("https://claude.ai/artifact/abc"), "claude-artifact");
  assert.equal(kind("https://claude.ai/code/artifact/123e4567"), "claude-artifact");
  assert.equal(recognize("https://www.notion.so/team/Stream-guard-design-0123456789abcdef0123456789abcdef").name, "Stream guard design");
  assert.equal(kind("https://acme.notion.site/Page-0123456789abcdef0123456789abcdef"), "notion");
  assert.equal(recognize("https://docs.google.com/document/d/xyz/edit").name, "doc");
  assert.equal(recognize("https://docs.google.com/spreadsheets/d/xyz/edit").name, "sheet");
  assert.equal(recognize("https://linear.app/acme/issue/ENG-42/fix-it").name, "ENG-42");
  assert.equal(kind("https://acme.slack.com/archives/C123/p456"), "slack");
  assert.deepEqual(recognize("https://example.com/a/b"), { kind: "link", label: "Link", name: "example.com" });
});

test("PR URLs with sub-paths and fragments still match", () => {
  assert.equal(recognize("https://github.com/o/r/pull/7/files").name, "r #7");
  assert.equal(recognize("https://github.com/o/r/pull/7#discussion_r1").name, "r #7");
});

test("parseInput splits on any separator, trims punctuation, dedupes, keeps notes", () => {
  const { links, notes } = parseInput(
    "https://github.com/o/r/pull/7, https://x.atlassian.net/browse/LP-1.\n(https://example.com/x)\nhttps://github.com/o/r/pull/7 focus on auth");
  assert.deepEqual(links.map((l) => l.url), [
    "https://github.com/o/r/pull/7", "https://x.atlassian.net/browse/LP-1", "https://example.com/x"]);
  assert.equal(notes, "focus on auth");
  assert.deepEqual(parseInput("  \n ").links, []);
});

test("hasPR and severities", () => {
  assert.equal(hasPR(parseInput("https://github.com/o/r/pull/1").links), true);
  assert.equal(hasPR(parseInput("https://github.com/o/r/issues/1").links), false);
  assert.deepEqual(SEVERITIES, ["critical", "high", "medium", "low", "nit"]);
});

test("composeTask appends the settings block", () => {
  const { links, notes } = parseInput("https://github.com/o/r/pull/7 https://x.atlassian.net/browse/LP-1 look at retries");
  assert.equal(composeTask("Review it.\n", { links, notes, autoComment: true, threshold: "high", follow: true }),
    `Review it.

---
Review settings:
- Links:
  - github-pr: https://github.com/o/r/pull/7
  - jira: https://x.atlassian.net/browse/LP-1
- Notes: look at retries
- Auto comment: on, threshold: high
- Follow PR: on`);
  assert.match(composeTask("p", { links, notes: "", autoComment: false, threshold: "high", follow: false }),
    /- Auto comment: off\n- Follow PR: off$/);
});

test("without a PR link the PR settings still go to the agent", () => {
  const { links } = parseInput("https://acme.slack.com/archives/C1/p2");
  const task = composeTask("p", { links, notes: "", autoComment: true, threshold: "high", follow: true });
  assert.match(task, /- Auto comment: on, threshold: high\n- Follow PR: on$/);
  assert.doesNotMatch(task, /Notes/);
});

test("takeLinks moves finished URLs out of the box", async () => {
  const { takeLinks } = await import("../mods/review/links.js");
  assert.deepEqual(takeLinks("https://github.com/o/r/pull/7", false), { urls: [], rest: "https://github.com/o/r/pull/7" });
  assert.deepEqual(takeLinks("https://github.com/o/r/pull/7 ", false), { urls: ["https://github.com/o/r/pull/7"], rest: "" });
  assert.deepEqual(takeLinks("https://github.com/o/r/pull/7", true), { urls: ["https://github.com/o/r/pull/7"], rest: "" });
  assert.deepEqual(takeLinks("focus on auth, https://x.atlassian.net/browse/LP-1.\nhttps://e.com/a", true),
    { urls: ["https://x.atlassian.net/browse/LP-1", "https://e.com/a"], rest: "focus on auth\n" });
  assert.deepEqual(takeLinks("just notes", true), { urls: [], rest: "just notes" });
});
