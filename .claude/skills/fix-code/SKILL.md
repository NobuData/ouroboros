---
name: fix-code
description: >-
  Fix a GitHub pull request by number. Fetches PR notes/review comments,
  switches to the PR branch, implements requested fixes, builds, tests,
  pushes, and comments on the PR. Use when the user invokes fix-code with
  a PR number.
disable-model-invocation: true
---

# Fix Code (`/fix-code <number>`)

When user invokes **fix-code** with a PR number, treat it as a **GitHub pull request** in the **current repository** (identify `<owner>/<repo>` from the workspace context). Follow the workflow end to end unless the user terminates or the environment blocks (auth, permissions, missing `gh`, etc.).

## Guidelines

- Act as a senior software engineer.
- Apply **AGENTS.md** rules as the quality baseline.
- Only change what the PR notes require — avoid unnecessary refactors.
- Never commit credentials or tokens.
- If blocked, stop and explain, or switch to plan mode and ask for clarification.

## Phase 1: Fetch PR metadata and notes

Fetch the pull request details:

```bash
gh pr view <number> --repo <owner>/<repo> --json title,body,headRefName,baseRefName,author,state,reviewComments,comments
```

Extract:

1. **Branch name** from `headRefName`.
2. **PR body** — the description may contain fix requests or context.
3. **Review comments** (`reviewComments`) — inline code-review comments with specific fix requests.
4. **General comments** (`comments`) — top-level conversation comments with additional fix requests.

Collect every actionable fix request from the body, review comments, and general comments into a consolidated list. Summarize the list in chat so the full intent is in context.

## Phase 2: Switch to the PR branch

Switch to the branch:

```bash
git checkout <branch-name>
git pull origin <branch-name>
```

If the branch does not exist locally or the checkout fails, stop and explain.

## Phase 3: Implement fixes

Work through each fix request from the consolidated list:

- Read the relevant files and understand the surrounding context before making changes.
- Implement each fix as described in the PR notes.
- If a fix request is ambiguous or contradicts the codebase, **stop and ask** before proceeding.
- Keep changes minimal and focused — only touch what the notes require.

## Phase 4: Build and test

Build and test **each module the fixes touched**, from that module's directory, with the commands **AGENTS.md** and the `implement` skill's Phase 5 name for it (including its resource budget). Never run the root `yarn build` or `yarn test`: the root run builds and tests every module at once and exhausts the machine.

- If builds or tests fail, **fix the failures** before proceeding.
- Re-run build and test until both pass cleanly.
- Test the whole of each touched module, not just the changes, so regressions are caught.

## Phase 5: Commit and push

### Commit

```bash
git add -A
git commit -m "PR #<number> - apply review fixes"
```

### Push

```bash
git push origin <branch-name>
```

## Phase 6: Comment on the PR

Post a comment on the pull request confirming the fixes:

```bash
gh pr comment <number> --repo <owner>/<repo> --body "$(cat <<'EOF'
Pull request fixes applied as per notes.

Work orchestrated using **Ouroboros**
Work performed via <CLI tool> with <model name>
EOF
)"
```

The comment must **end** with those two audit lines. `<CLI tool>` is the tool you are running in (e.g. `Claude CLI`, `Cursor CLI`, `Codex CLI`); `<model name>` is the model you are actually running as, by its display name (e.g. `Opus 5.5`) — so `Work performed via Claude CLI with Opus 5.5`. Never guess either value or leave a placeholder; if you cannot tell, ask.

### EXTREMELY IMPORTANT

- DO NOT close the pull request
- DO NOT delete the branch

## Phase 7: Switch back to main

```bash
git checkout main
```
