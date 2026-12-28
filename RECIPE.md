# Review

A dialog that starts a code-review agent. The person pastes a PR and its context (the Jira task, the design doc), adjusts the prompt if needed, picks a space, and presses Start Review: a new tab runs `claude` with the prompt and a settings block as its first message. The agent ranks its comments by severity with an effort estimate, posts the ones at or above a threshold inline, asks about the rest, and can keep following the PR for new commits.

![Review](preview.png)

## Installing it (for the agent doing it)

Follow "Layouts and mods other people made" in `~/.config/herdr-app/AGENTS.md`: copy `mods/review` to `~/.config/herdr-app/mods/review` and run `herdr-app check` on it. It has no `keys.json` and adds nothing to the layout; it appears in the command palette. Tell the person it runs programs: `sh` and `git` to find the PR repo's local clone under `~/git/*/<repo>`, and the agent (`claude`) in the tab it opens.

## Updating it (for the agent doing it)

1. Find the installed copy: the folder under `~/.config/herdr-app/mods/` whose `mod.json` has `"title": "Review"` (normally `review`; keep its name if it was renamed). If it is a symlink, it is a development install: `git pull` in the checkout it points to, run `npm run reload` there, and stop.
2. Take the latest release's tag from `https://github.com/omriza/herdr-review/releases/latest` and read its notes and every file of `mods/review` at that tag.
3. Replace the installed folder with that `mods/review`, in place: delete it and copy the new one under the same name. Keep the person's edits to `prompt.md` if they changed it: diff it against the old release's copy first, and carry their changes over.
4. Run `herdr-app check` on the folder. It must pass.

## What you see

A 600×640 dialog (`mod.json` `overlay`) on the theme's `popover` color, 13px text, in three parts.

1. **Header**, bordered below: a 28px rounded square in `accent` at 15% alpha holding the review icon (`icons/review.svg`, tinted `accent`), then "Start a review" (14px semibold) over "Paste the PR and its context" (11.5px, `dim`).
2. **Body**, scrolling, 18px side padding, 14px gaps:
   - The links box: a rounded 8px box on `background`, border `accent` while focused and `input` otherwise. Recognized links sit at the top as chips (24px tall, `raised`, 12px radius): source icon, source label (11px `dim`), short name (12px), and a × that removes the chip. Under them a textarea (2 to 6 rows, growing) with the placeholder "Paste links (PR, Jira task, design) or notes…".
   - The prompt row: "Prompt" (11.5px semibold `muted`), "default · 5 steps" or "edited for this review" (`accent`), then Reset (only when edited) and Edit ▸ / Hide ▾ on the right. Edit shows the prompt in a 9-row textarea below.
   - The options panel (rounded 8px, `background`, `border`): "Follow PR" with a switch and "re-review new commits" (`dim`) at the right; "Auto comment" with a switch and a segmented threshold at the right: critical, high+, medium+, low+, all. Switches are 28×16, `accent` when on. Without a GitHub PR link the panel stays usable and says "No PR link yet: these apply to a PR the agent finds in the links."
   - The agent panel (same look): "Model" with a segmented default, Fable, Opus, Sonnet; "Effort" with default, low, med, high, xhigh, max.
   - The space row: "Space" on the left, a 300px dropdown field on the right showing "＋ New space" or the space's name, with a hint: where a new space opens ("in ~/git/acme/payments", "asks for a folder", "in ~") or the space's machine and branch. Open, it lists New space and every space below it (28px rows, ★ on the default).
3. **Footer**, bordered above on black at 12% alpha: "★ default space: X" (`dim`), or "☆ make X the default" (`muted`, clickable); any error in `blocked`; Cancel; and Start Review on `solid` with a "⌘↵" keycap.

## How it behaves

- Opened by the palette entry "Review: start a review" (`mod.open {name: "review"}`). The links box has the keyboard.
- Pasting (a change that adds more than one character) turns every URL in the box into a chip; while typing, a URL becomes a chip once a space or comma follows it. Duplicates are skipped. Trailing punctuation is trimmed. What's left in the box is notes.
- Recognized sources and chip names: GitHub PR/issue (`<repo> #<n>`), commit (`<repo> @<sha7>`), file (file name); Jira `browse/KEY-n` or `selectedIssue=KEY-n`; Confluence (page title); Claude artifact; Notion (title without the id); Google Docs (doc, sheet, slides); Linear (`KEY-n`); Slack (thread); anything else (host).
- Follow PR, Auto comment and the threshold always go to the agent, which applies them to the PR it finds in the links when none is pasted directly; they're remembered in `localStorage` (`follow`, `autoComment`, `threshold`), as are `model` and `effort` (null for default) and the default space (`defaultSpace`, null for New space).
- ⌘↵ (also inside the text boxes, via their `submit` event) or Start Review: compose the task, then
  - an existing space: `tab.new {space, name: "review <name>", argv: ["claude"], task}`, plus `folder` = the PR repo's local clone when the space is on this machine and the clone exists;
  - New space: `space.new {folder, tab: "review <name>", argv: ["claude"], task, machine: ""}`, where folder is the clone, else a `pickFolder` prompt when there's a PR (cancel aborts), else home.
  - `argv` is `claude`, plus `--model <model>` and `--effort <effort>` when not default.
  - `<name>` is the first PR chip's name, else the first link's. The dialog closes. Errors stay in the footer.
- The task is the prompt text, a `---` line, then:
  ```
  Review settings:
  - Links:
    - github-pr: <url>
    - jira: <url>
  - Notes: <notes>
  - Auto comment: on, threshold: high
  - Follow PR: on
  ```
  Notes only when there are some ("Auto comment: off" when off).
- `prompt.md` is the default prompt, read when the dialog opens: without a github-pr link, find the PR in the other links (ask if none or several); read every link first, rank comments by severity (critical, high, medium, low, nit) with effort (low / med / high), file:line, problem and fix; post at or above the threshold without asking when Auto comment is on and ask about the rest (ask about all when off); when Follow PR is on keep watching for new commits after its turn ends and re-review only what changed; never modify the local checkout (use a separate worktree); end every pass with a summary.

## Built from

- `main.js`: the dialog view (`View`), `TextareaState`/`Textarea` for the links and prompt, `Scrollbar`, `svg()` icons. Herdr: `spaces`, `run` (`tab.new`, `space.new`), `exec`, `readTextFile`, `pickFolder`, `home`, `appHome`, `props`, `closeOverlay`, `theme`.
- `links.js`: pure functions, tested with `node --test` (`test/` at the repo root): `recognize(url)`, `parseInput(text)`, `takeLinks(text, pasted)`, `composeTask(prompt, options)`, `hasPR(links)`.
- Finding the clone: `sh -c` loops over `$HOME/git/*/<repo>` and matches `git remote get-url origin` against `owner/repo`, case-insensitive.
- Icons in `icons/`: github, jira, confluence, artifact, notion, google, linear, slack, link, review.

## Watch out

- Herdr reads mod files through a symlink but doesn't watch it: after editing a `--link` install, touch the link (`npm run reload`).
- ⌘↵ is handled on the dialog's root `on_key_down`, not by the text boxes.
- The clone lookup only searches `~/git/<any folder>/<repo>`.
- Remote spaces: New space is always created on this machine; an existing remote space gets no `folder`.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/review` passes and `npm test` passes.
- The palette entry opens the dialog with the links box focused.
- Pasting a PR, a Jira and a Notion link shows three chips with the right names; × removes one.
- Follow PR and Auto comment can be set with only a Slack link pasted, and the composed task carries them.
- With a PR whose repo is cloned under `~/git`, New space shows "in <that clone>", and Start Review opens a space there with a tab named "review <repo> #<n>" running `claude` with the composed task.
