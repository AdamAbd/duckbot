# Issue tracker: GitHub

The issues and specs for this repository are GitHub issues in `AdamAbd/duckbot`. Use the `gh` CLI for all operations.

This repository is public. Never put Secret values, private data, or User content in an issue or a comment.

## Conventions

- **Title**: a roadmap ticket starts with its milestone and number, for example `[M19-8] Finish the Base UI migration and remove Radix UI`.
- **Language**: write issues in ASD-STE100. Use the Technical Names from [GLOSSARY.md](../../GLOSSARY.md).
- **Drafts**: git ignores `.scratch/`. You can keep drafts there, but GitHub is the source of truth.
- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for a body with more than one line.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --limit 200 --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`. Add `--label` and `--state` filters as necessary. The default limit of `gh` is only 30 issues.
- **Make a sub-issue**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>`.
- **Blocking**: use the native issue dependencies of GitHub, not text in the body. Use `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>`. An agent can start a ticket only when all its blockers are closed.
- **Count open blockers**: `gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by`. The value 0 means that an agent can start.
- **Comment on an issue**: `gh issue comment <number> --body "..."`.
- **Add or remove labels**: `gh issue edit <number> --add-label "..."` or `--remove-label "..."`. See [triage-labels.md](./triage-labels.md).
- **Close an issue**: add the explanation with `gh issue comment <number> --body "..."`, then use `gh issue close <number>`. On a closed issue, `gh issue close --comment` discards the comment.

The sub-issue and blocking flags need `gh` 2.94 or later.

`gh` finds the repository from the git remote. Before the first `gh issue create` of a session, run `gh repo view --json nameWithOwner`. If the result is not `AdamAbd/duckbot`, stop and ask the owner. Never create issues in `mattpocock/skills`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set this to `yes` to let `/triage` read external pull requests as feature requests.)_

When the value is `yes`, pull requests use the same labels and states as issues:

- **Read a pull request**: `gh pr view <number>`, then `gh pr view <number> --comments`, then `gh pr diff <number>`.
- **List external pull requests**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment, label, or close**: `gh pr comment`, `gh pr edit --add-label` or `--remove-label`, and `gh pr close`.

Issues and pull requests share one number sequence. For a bare `#42`, try `gh pr view 42` first, then `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read the issue as in **Read an issue** above.

## Wayfinding operations

The `/wayfinder` skill uses these operations. The **map** is one issue, and its **child** issues are the tickets.

- **Map**: one issue with the label `wayfinder:map`. Its body holds the Notes, Decisions so far, and Fog sections.
- **Child ticket**: a sub-issue of the map with one label: `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, or `wayfinder:task`.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the open sub-issues that have no assignee and no open blocker. The first result is the next ticket. `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`.
- **Claim**: `gh issue edit <n> --add-assignee @me`. This must be the first write of the session.
- **Resolve**: add the answer with `gh issue comment <n> --body "<answer>"`, then use `gh issue close <n>`. Then add a short summary and a link under `## Decisions so far` in the map.
