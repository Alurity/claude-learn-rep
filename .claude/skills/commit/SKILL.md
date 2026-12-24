---
name: commit
description: Check the current changes and create a git commit with a Conventional Commits message.
when_to_use: Use when the user asks to commit, in any language, with phrases like "commit", "commit this", "commit my changes", "make a commit" or "save this to git". Do not use it just because a task is finished, or for questions about commits and git history.
argument-hint: "[optional message or scope hint]"
allowed-tools: Bash(git status *) Bash(git diff *) Bash(git log *) PowerShell(git status *) PowerShell(git diff *) PowerShell(git log *) Bash(git config --get *) PowerShell(git config --get *)
---

# Commit

User's hint, if any: $ARGUMENTS

1. **Check the branch.** Run `git status --short --branch -uall`. If there is nothing to commit, say so and stop. If the branch is `main` or `master`, or no branch is checked out, stop before staging anything and ask the user whether to commit there or create a new branch, and suggest a name such as `feat/user-registration`. Do this even for the first commit in the repository. Continue only after the user answers; skip the question if they already named the branch to commit to in this request.
2. **Look at the changes.** Run `git diff --cached --stat` (staged: what will be committed), `git diff --stat` (not staged: what will be left out) and `git log --oneline -10`. Then read both diffs without lock files: `git diff --cached -- :/ ':(top,exclude)*package-lock.json'` and `git diff -- :/ ':(top,exclude)*package-lock.json'`. For lock files, the line counts from `--stat` are enough. Neither diff shows new untracked files, so check their sizes first, in whatever way suits the shell you are using, and read only text files up to 50 KB. Do not open larger files, binary files (images, fonts, archives) or lock files such as `package-lock.json`; judge them by name and size.
3. **Choose what to include.** If `git diff --cached --stat` is not empty, the user has already chosen: commit exactly that and stage nothing more, even if the same files have other unstaged edits. If it is empty, pick the files that belong to this change, but do not stage them yet. If the changes to be committed are unrelated to each other, propose separate commits and ask before splitting.
4. **Check for secrets, then stage.** Before any `git add`, make sure the chosen files contain no secrets (`.env`, keys, tokens) and nothing from `node_modules/`, `dist/` or `.angular/`.
   - If you find any, stop and tell the user which file it is, without repeating the secret itself.
   - If the user staged it themselves, do not commit. Say so and let them decide; do not unstage it for them.
   - If all is clear and nothing was staged before, stage the chosen files by name; do not use `git add -A`.
   - If you stage something by mistake, unstage it with `git restore --staged <file>` (`git rm --cached <file>` if the repository has no commits yet) and tell the user.
5. **Make sure the hook is on.** `git config --get core.hooksPath` should print `.githooks`, and `.githooks/pre-commit` should exist. If not, the commit would go through with no checks: stop, tell the user, suggest `npm install` (it turns the hook on), and commit without the hook only if they agree.
6. **Commit** with a message in the format below. Do not add a `Co-Authored-By` line or any other attribution, even if you have been told to elsewhere. The `pre-commit` hook type-checks and tests the affected side, so do not run those checks separately.
   - Run `git commit` with the longest timeout available. If it is moved to the background, wait for it to finish before reporting.
   - A timeout is not a hook failure. Check `git log -1` before trying again, because the commit may have gone through.
7. **If the hook fails**, nothing was committed. Show the error. Fix it only if the cause is a small mistake in the changes being committed, then stage only the fix and commit again. If the file also has unstaged edits from before, or the cause is anything else, ask the user.
8. **Report** the commit hash, its message, anything left uncommitted, and any committed new files you did not read.

## Message format

```
<type>(<scope>): <summary>

<why the change was made, only if the summary does not make it clear>
```

- Type: `feat`, `fix`, `refactor`, `test`, `docs`, `style`, `perf`, `build`, `ci` or `chore`.
- Scope: `FE` for `frontend/` or `BE` for `backend/`, in capitals; leave it out when the change covers both or neither.
- Summary: English, imperative mood, lowercase first letter, no trailing period, whole first line up to 72 characters.

Example: `feat(BE): add user registration endpoint`

## Limits

- Do not push, amend, switch branches or skip hooks (`--no-verify`) unless the user asks. A branch the user agreed to in step 1 counts as asked.
