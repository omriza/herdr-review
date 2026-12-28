# herdr-review

A [Herdr](https://herdr.dev) mod that starts a code-review agent from a dialog. Paste the PR, the Jira task and the design; the mod recognizes each link, appends the review settings to an editable prompt, and opens `claude` in the space you pick.

https://github.com/user-attachments/assets/6c667e19-d009-4baa-a684-23752d44369d

## Install

Needs the Herdr desktop app.

In Herdr, give your agent this:

> Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/omriza/herdr-review

It follows [`RECIPE.md`](RECIPE.md). Or by hand:

```sh
git clone https://github.com/omriza/herdr-review && cd herdr-review
./install.sh          # copies; ./install.sh --link symlinks to this checkout
```

## Use

Command palette: **Review: start a review**.

- **Links**: any number, any separator. Recognized: GitHub PRs, issues, commits and files, Jira, Confluence, Claude artifacts, Notion, Google Docs, Linear, Slack. Text that isn't a link goes to the agent as notes.
- **Prompt**: the default lives in `mods/review/prompt.md`; edits in the dialog apply to that run only.
- **Follow PR**: the agent keeps watching the PR and re-reviews new commits.
- **Auto comment** with a threshold: comments at or above it are posted inline without asking; the agent asks about the rest. Without a GitHub PR link they apply to a PR the agent finds in the other links (e.g. a Slack thread).
- **Space**: an existing space, or a new one in the PR repo's local clone (`~/git/*/<repo>` matched by its `origin`; otherwise a folder picker). "set as default" remembers the choice.
- `⌘↵` starts, `esc` closes.

## Develop

`npm test` runs the link tests. With a `--link` install, run `npm run reload` after edits (Herdr doesn't watch through the symlink).
