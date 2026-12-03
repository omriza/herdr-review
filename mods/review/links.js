// Recognizes pasted review links and composes the agent's first message. Pure: tested with node.

export const SEVERITIES = ["critical", "high", "medium", "low", "nit"];

const words = (slug) => decodeURIComponent(slug).replace(/[+_-]+/g, " ").trim();

// [kind, label, test(url) => name | null, repo?(match)]
const RULES = [
  ["github-pr", "PR", /^github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/, (m) => `${m[2]} #${m[3]}`],
  ["github-issue", "Issue", /^github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/, (m) => `${m[2]} #${m[3]}`],
  ["github-commit", "Commit", /^github\.com\/([^/]+)\/([^/]+)\/commit\/([0-9a-f]{7,40})/i, (m) => `${m[2]} @${m[3].slice(0, 7)}`],
  ["github-file", "File", /^github\.com\/([^/]+)\/([^/]+)\/blob\/.*?([^/]+)$/, (m) => m[3]],
  ["jira", "Jira", /^[^/]+\.atlassian\.net\/(?:browse\/([A-Z][A-Z0-9]+-\d+)|.*[?&]selectedIssue=([A-Z][A-Z0-9]+-\d+))/, (m) => m[1] ?? m[2]],
  ["confluence", "Confluence", /^[^/]+\.atlassian\.net\/wiki\/(?:.*\/pages\/\d+\/([^/?#]+))?/, (m) => (m[1] ? words(m[1]) : "page")],
  ["claude-artifact", "Artifact", /^claude\.ai\/(?:code\/)?artifact\/[\w-]+/, () => "artifact"],
  ["notion", "Notion", /^(?:www\.)?(?:notion\.so|[^/]+\.notion\.site)\/(?:.*\/)?([^/?#]+)/, (m) => words(m[1].replace(/-?[0-9a-f]{32}$/, "")) || "page"],
  ["google-doc", "Google", /^docs\.google\.com\/(document|spreadsheets|presentation)\//, (m) => ({ document: "doc", spreadsheets: "sheet", presentation: "slides" })[m[1]]],
  ["linear", "Linear", /^linear\.app\/[^/]+\/issue\/([A-Z][A-Z0-9]+-\d+)/, (m) => m[1]],
  ["slack", "Slack", /^[^/]+\.slack\.com\/archives\//, () => "thread"],
];

export function recognize(url) {
  const bare = url.replace(/^https?:\/\//i, "");
  const path = bare.replace(/#.*$/, "");
  for (const [kind, label, re, name] of RULES) {
    const m = (kind === "github-file" ? path.replace(/\?.*$/, "") : bare).match(re);
    if (!m) continue;
    const out = { kind, label, name: name(m) };
    if (kind === "github-pr") out.repo = { owner: m[1], repo: m[2] };
    return out;
  }
  let host = "";
  try { host = new URL(url).host; } catch {}
  return { kind: "link", label: "Link", name: host || url };
}

export function parseInput(text) {
  const links = [], seen = new Set(), notes = [];
  for (const token of text.split(/[\s,]+/).filter(Boolean)) {
    const m = token.match(/https?:\/\/[^\s<>"'()]+/i);
    if (!m) { notes.push(token); continue; }
    const url = m[0].replace(/[.,;:!?)\]>]+$/, "");
    if (seen.has(url)) continue;
    seen.add(url);
    links.push({ url, ...recognize(url) });
  }
  return { links, notes: notes.join(" ") };
}

export const hasPR = (links) => links.some((l) => l.kind === "github-pr");

export function composeTask(prompt, { links, notes, autoComment, threshold, follow }) {
  const lines = ["---", "Review settings:", "- Links:", ...links.map((l) => `  - ${l.kind}: ${l.url}`)];
  if (notes) lines.push(`- Notes: ${notes}`);
  if (hasPR(links)) {
    lines.push(autoComment ? `- Auto comment: on, threshold: ${threshold}` : "- Auto comment: off");
    lines.push(`- Follow PR: ${follow ? "on" : "off"}`);
  }
  return `${prompt.trimEnd()}\n\n${lines.join("\n")}`;
}

// URLs ready to become chips: all of them after a paste, else those already followed by a separator.
// Returns them with the text that stays in the box.
export function takeLinks(text, pasted) {
  const urls = [];
  const rest = text.replace(/https?:\/\/[^\s<>"'(),]+(?=([\s,]|$))/gi, (url, after, offset) => {
    if (!pasted && offset + url.length === text.length) return url;
    urls.push(url.replace(/[.;:!?)\]>]+$/, ""));
    return "";
  });
  return { urls, rest: urls.length ? rest.replace(/^[\s,]+/, "").replace(/[ \t,]{2,}/g, " ").replace(/[ \t]+$/gm, "") : text };
}
