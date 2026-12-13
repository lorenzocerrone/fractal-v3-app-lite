---
name: build-step
description: Build one step of a large plan of this repository (docs/<name>-plan.md) from start to merge - branch, build, tests, pull request to the branch of the plan, review by a fresh agent, fixes, merge into the branch of the plan. Use it when the user types /build-step, with the plan and the step (for example "/build-step centre-pane 3", "/build-step centre-pane next", "/build-step centre-pane all").
---

# One step of a large plan, from start to merge

A large plan of this repository is built in steps, by several sessions at one time,
each in its own clone. The clones share nothing but `origin`: the branches and the pull
requests there say what is done, what is taken and what is free. Each step is one branch
and one pull request **into the branch of the plan, never into `main`**. A fresh agent reviews the
pull request, you fix what it finds, and you merge the step into the branch of the
plan yourself. The user does not look at a step: the user reviews the branch of the
plan once, before it goes to `main`. So the plan is what the user approved, and a step
builds the plan as it is written.

Arguments: the name of the plan (`centre-pane` for `docs/centre-pane-plan.md`), then a
step id, or `next`, or `all`.

## What you may and may not do

- You may commit, push, open pull requests into the branch of the plan and merge them
  there, with no question to the user. The file `CLAUDE.md` gives this for large plans.
- Never push to `main`, never merge anything into `main`, never force-push the branch
  of the plan, never edit the plan or its mocks.
- One step at a time, in this clone only. Claim a step only when no step of yours is
  open: the other steps that are ready are for the sessions of the other clones. No
  second claim, no second worktree or clone, no two builds at one time.
- Stop and ask the user in one case only: the step cannot be built without a change
  that the user would see and that the plan or its mocks do not show (another layout,
  another word for a thing, a feature left out, a decision of "Decided with the user"
  not kept). Say what, why, and the choices. Everything smaller you decide yourself,
  with the smallest reading that fits the plan, and you write it under "Deviations" in
  the pull request.

## 0. Read, and find the step

1. Read all of the plan, and its section "How this plan is built": it names the branch
   of the plan, the pattern of the branches of the steps, the mocks, the tests, and for
   each step what it owns, what is out of its scope and what it needs.
2. Read the mocks of the step as text (the plan says where they are).
3. `git fetch origin`. If the branch of the plan is not on `origin`, create it from
   `origin/main` and push it.
4. The state of the plan, from `origin` and not from this clone. The branch of a step
   has the exact name that the plan gives, so the name says the step:
   - **merged**: a merged pull request from its branch into the branch of the plan
     (`gh pr list --base <plan branch> --state merged --json headRefName,number`);
   - **claimed**: its branch is on `origin` (`git ls-remote --heads origin`), merged or
     not, with or without a pull request;
   - **ready**: not claimed, and every step of its "Needs" is merged;
   - **waiting**: the rest.
5. The step: the one that was named, if it is ready. With `next` or `all`: the first
   ready step in the order of the queue of the plan, and only that one. Say in three
   lines what is merged, what is claimed (with the link of each pull request) and what
   is ready. If the named step is not ready, or no step is, say which step waits for
   which: do not take a claimed step, even when its pull request looks old. Then, with
   a step id or `next`, stop. With `all`, wait, unless every step is claimed: then
   stop, after "The end of the plan" below if every step is merged.
   - Wait without spending turns: one shell loop in the background (or Monitor) that
     reads `git ls-remote origin refs/heads/<plan branch>` every 5 minutes and ends
     when the head of the branch of the plan moves, that is, when a step is merged.
     Then go back to 0.3.
   - Stop when the head has not moved for 6 hours: a session is likely waiting for
     the user. Say which step it is.
6. The working tree must be clean. If it is not, stop and say what is there.

## 1. Claim, then build

Claim the step before any work, so that a session in another clone does not start it:

- Branch from the latest branch of the plan, with the exact name of the plan. Make one
  empty commit ("<plan> step <id>: claimed") and push it with
  `git push origin HEAD:refs/heads/<branch>`.
- If the push is refused, another session took the step in the meantime: delete your
  local branch and go back to 0.4. Never force this push.
- Open the pull request at once, as a draft, into the branch of the plan, with the
  title of section 3 and "In progress" as its body.

Then build:

- If the plan names a model for the step and it is not the one you run on, do the
  build in a subagent on that model (the Agent tool takes `model`), give it this
  section and the step, and continue the same subagent for the fixes of the review.
- Touch the files that the step owns. A file that another step owns: do not change it;
  work around it if that is small, and if not, write it under "Needs from other steps".
- Follow the style of the repository: code, comments, commit messages. Use the words
  of `lib/words.js` and the components of `lib/ui/`; add no colour of your own.
- Tests: a test reads a `data-testid` or a `data-state`, not the text of another pane.
  Add tests for what you add (pytest for the server, `node --test` for pure JS,
  Playwright for pages), and update the tests that your change moves.

## 2. Before the pull request

- `git fetch origin`, then rebase the branch on the branch of the plan.
- Run the tests that the plan lists, on the rebased branch. All must pass. Read the
  line "N passed" of each run, not the exit code of a chain of commands.
- For a step of the UI: build the UI, open the demo project, and take one to three
  screenshots of what changed.

## 3. The pull request

The draft of the claim, from the branch of the step **to the branch of the plan**.
Title: "<plan> step <id>: <what>". Push the work, write the body, and mark it ready
(`gh pr ready <number>`). The body, with these headings:

- **Built**: the items of the step, in the words of the plan.
- **Left out**: what the step names and you did not build, and why. Empty is best.
- **Deviations**: each place where the code is not what the plan or the mock says, with
  the reason. "None" when there is none.
- **Needs from other steps**
- **Tests**: what ran, with the "N passed" lines.
- Screenshots, for a step of the UI.

## 4. The review, by an agent that did not build

Start a fresh agent (Agent tool, general purpose, model `fable`) with the text below,
the number of the pull request and the step filled in. Give it no summary of what you
did and no opinion: it reads the plan, the mocks and the code.

```text
Review pull request <number> of this repository. It builds step <id> of
docs/<name>-plan.md and goes into the branch <plan branch>, not into main. Read the
plan first, all of it, and the mocks of the step. Do not edit, commit, push, approve
or merge anything.

Check, against the code and not only the diff:
- it builds what the plan says for this step, and what the mocks show; each difference
  is listed under "Deviations" in the pull request, and none of them is a change the
  user would see that the plan does not hold;
- it keeps every point of "Decided with the user" of the plan;
- it touches only the files the step owns;
- it breaks nothing that a later step or another pane relies on;
- it is rebased on the branch of the plan, and its tests pass there (run the tests
  that the plan lists);
- for the UI: a person can use the page, with the keyboard too, and the words and
  colours come from lib/words.js and lib/ui/.

Post your report as one comment on the pull request (gh pr comment), and give me the
same text: a verdict in one line (merge / merge after fixes / do not merge), then the
findings ranked, each with its evidence (file:line) and the fix. Keep it short.
```

Then:

- "merge": go to 5.
- "merge after fixes" or "do not merge": fix each finding, or answer it in a comment
  on the pull request when it is wrong, with the evidence. Run the tests again, push,
  and continue the same reviewer (SendMessage) with "the fixes are pushed, read
  again". It posts a new comment.
- At most three rounds. If the verdict is not "merge" after the third, leave the pull
  request open, do not merge, and go to 6 with what stands between it and a merge.

The comments stay on the pull request: they are the record that the user reads at the
final review.

## 5. Merge into the branch of the plan

- Wait for the checks of the pull request (`gh pr checks <number> --watch`). A red
  check is a finding: fix it, and ask the reviewer again if the fix is more than a line.
- Merge with a merge commit, and delete the branch of the step: `gh pr merge <number>
  --merge --delete-branch`. Check that the base is the branch of the plan before you
  merge.

## 6. Report, and what comes next

One paragraph: the step, the link of the pull request, the rounds of the review, the
deviations, and the steps that are ready now.

- With a step id or `next`: stop here.
- With `all`: now that this step is merged, take the next one, from 0.3: other
  sessions merged and claimed steps in the meantime. Do each build in a subagent, one
  after the other and never two at one time, so that this session keeps room for the
  steps that follow. Stop at the first step that needs the user, or that is not merged
  after three rounds.

## The end of the plan

When every step of the plan is merged into its branch, and no such pull request is
open yet: open one pull request from the
branch of the plan to `main`. Its body lists the steps with the links of their pull
requests, and gathers every "Deviations" and "Left out" entry of them in one list. Do
not merge it. The user reviews it and merges.

## On this machine

- `gh` may not read the format of this repository: pass
  `-R lorenzocerrone/fractal-v3-app-lite` to each `gh` command.
- Several sessions can run `pixi run -e app ui-test` at one time: each run takes a free
  port. Two runs at one time are slower; a test that fails on a timeout only is run
  again alone before it counts as a failure.
