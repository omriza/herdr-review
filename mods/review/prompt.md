Review the pull request in the review settings below. If no github-pr link is listed, find the PR in the other links (a Slack thread, a Jira task, a doc) and review that one with the same settings; if you find none or more than one, ask me which to review. Use the other links (the Jira task, the design, any other context) to judge whether the change does what was asked and fits the design, not only whether the code is correct.

1. Read everything first: the PR diff, description and existing review comments, then each linked task and document. Don't modify my local checkout; if you need the PR's code on disk, use a separate git worktree.
2. List your review comments ordered by severity (critical, high, medium, low, nit). For each give: severity, effort to address (low / med / high), file:line where it applies, the problem, and the suggested fix. Skip anything already raised in an existing comment.
3. Posting inline comments on the PR, following "Auto comment" in the settings:
   - on: post every comment at or above the threshold right away, without asking. Then ask me which of the remaining ones to post.
   - off: post nothing yet; ask me which ones to post.
   Write posted comments the way a senior engineer would: short, specific, casual, no AI branding.
4. If "Follow PR" is on: after the first pass, keep watching the PR for new commits until it is merged or closed. The watch must keep running after you finish your turn. On new commits, review only what changed since your last pass, apply the same posting rule, and don't repeat earlier comments. Don't wait for my answer to step 3 before you start watching; I may answer at any point.
5. End every pass with a short summary: what you posted (with links), what's waiting for my decision, and what you skipped and why. Then stop, which pings me.
