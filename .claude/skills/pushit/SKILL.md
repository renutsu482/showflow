---
name: pushit
description: Check, commit and push the current work in one go, following the project's own rules. Use when the user types /pushit or says "pushit", "push it", "push'la", "commit and push", "ship this to GitHub".
---

# pushit

Take the work in the current repository from "edited" to "on GitHub": run the checks, commit, push, and finish the way the project asks (pull request or fast-forward of the main branch). Stop and report as soon as a step fails; never push work that does not pass.

The project's instruction files (`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`) win over everything below. Read them first for: branch naming, commit language, required checks, change log rules, which GitHub account pushes, and how work reaches the main branch.

## Steps

1. **Look.** Run `git status -sb` and `git log --oneline -5`. Note the branch, uncommitted changes and commits GitHub lacks ("ahead").
   - Nothing to commit and nothing ahead: say so and stop.
   - Changes you did not make in this session: list them and ask before including them.

2. **Keep secrets out.** Never stage `.env`, key files, credentials or tokens. If one shows up as untracked or changed, leave it out and tell the user. If a tracked file contains a secret, stop.

3. **Pick the branch.**
   - On a work branch: stay on it.
   - On the default branch (`main`, `master`): create a branch named the way the project asks, or `<topic>` in kebab-case if it says nothing. Commit to the default branch directly only when the project or the user says so.

4. **Run the checks** the project names, in its order. Without instructions, run what `package.json` (or the project's build file) offers of: format check, lint, typecheck, tests, build.
   - A check fails: fix it if the cause is in this work, run it again, and go on only when everything passes. If you cannot fix it, stop and show the failing output.
   - Tests that were skipped (for example because a database is missing): say which.

5. **Update the change log** if the project keeps one (a "Change log" section in `CLAUDE.md`, a `CHANGELOG.md`): add what changed, in the same commit. Keep docs and example config (`.env.example`, README) in step with the change.

6. **Commit.** Stage the files of this work by name or with `git add -A` after step 2. Write the message in the project's language and style: a short subject line that says what changed, then a body with the why when it is not obvious. End the message with the attribution line this session was given, if any. One commit per coherent change; do not amend commits that are already pushed.

7. **Check the account.** If the project names the account that pushes, compare it with `gh auth status` and `git config user.name`. If it differs, stop and tell the user; do not switch accounts yourself.

8. **Push.** `git push -u origin <branch>`. If the push is rejected because the remote has new commits, `git pull --ff-only`; if that fails, merge the remote branch in, run the checks again, then push. Never force-push and never skip hooks (`--no-verify`).

9. **Finish the way the project asks.**
   - **Pull request:** open one with `gh pr create` unless it exists; put the summary, the decisions made (the project's "Assumptions" list, if it has one) and what was not verified into the description.
   - **Fast-forward of the main branch:** only when CI for the pushed commit is green. Check once with `gh run list --branch <branch> --limit 1`. Green: `git switch main && git pull --ff-only && git merge --ff-only <branch> && git push`. Still running or red: do not merge; say so.
   - **Nothing stated:** push only, then ask whether to open a pull request.
     Do not poll CI in a loop.

10. **Report**, in the user's language and in a few lines: branch, commit hash and subject, what the checks showed (numbers), CI state, where the work is now (branch, pull request link, main), and anything left open or not verified.

## Never

- Force-push, rewrite pushed history, or delete branches.
- Push with failing checks, or hide a failure.
- Commit secrets or files the user did not want included.
- Merge into the main branch when CI is not green, or when the project asks for a review first.
