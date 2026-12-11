# The prompts of the demo sessions

Two prompts for the work of `docs/demo-plan.md`: one for a session that builds a
package, one for the review of its pull request. Copy the text of the block into a
new Claude Code session at the root of the repository.

## A session that builds a package

```text
You are one of up to three parallel Claude Code sessions working on the demo of
fractal-v3-app-lite. The plan is docs/demo-plan.md on main: read all of it first,
in particular "The work", "The work in parallel" (packages, owned files, models,
"Running a session", rules) and "The contracts". The plan is the spec for your
work; do not edit docs/demo-plan.md.

## 0. Find your package, then STOP
- git fetch origin. Look at origin/main, the branches demo/* on origin and the
  open pull requests.
- If I named a package here, it is that one: PACKAGE = <P? or leave empty>.
  Otherwise take the FIRST package of the queue of "Running a session" that has
  every dependency merged into origin/main and that no branch demo/pN-* and no
  open pull request claims. A dependency counts only when its pull request is
  merged.
- Then write, in four lines, and stop without changing anything:
  1. the package, its branch and what it builds;
  2. the model and effort the plan gives it, and the model you run on;
  3. the packages that are claimed or open now;
  4. the packages that wait, each with the dependency it waits for.
  If no package is ready, say so in line 1.
- Wait for my answer. I switch the model if needed and answer "go", or name
  another package. Do not claim the branch before "go".

## 1. Claim it
Branch from the latest origin/main with the exact branch name of the plan.
Push the branch as soon as you have the first real commit, so other sessions see
it is taken.

## 2. Do the work
- Touch only the files your package owns in the plan's table. Shared files are
  add-only, as the rules of the plan list them: add new functions, exports and
  words, change no existing line.
- If you need a change in a file another package owns, do not make it: work
  around it if it is small, otherwise note it in the pull request under "Needs
  from other packages".
- Implement the contracts exactly as the plan writes them. If a contract is wrong
  or underspecified, choose the smallest consistent reading, implement it, and
  flag it in the pull request under "Contract notes".
- Use the words of lib/words.js and the components of lib/ui/; add no colours of
  your own. The app stays usable by a person first; no "smart" guessing in the UI.
- Tests: a test reads a data-testid or a data-state, never the text of another
  pane. Update the tests of your own pane that your text changes break; add tests
  for what you add (pytest for the server, node --test for pure JS, Playwright for
  pages).
- Follow the repository's existing style: code, comments, commit messages.

## 3. Before the pull request
- git fetch origin && git rebase origin/main
- All must pass on the rebased branch:
    pixi run -e app test
    pixi run -e app ui-unit
    pixi run -e app ui-test
  and the package's own tests if it has some (e.g. pixi run -e dev test for P5).
- For a package of the UI: build the UI, open the demo project, and take one to
  three screenshots of what changed, for the pull request.

## 4. Open the pull request, then stop
- From your branch to main, titled "<package id>: <what>". Description: what was
  built (items of the plan), what was left out and why, Contract notes, Needs
  from other packages, how it was tested, screenshots.
- Do not merge it: it is reviewed, and I merge. Do not start a second package in
  this session. End with one paragraph and the link of the pull request.
```

## The review of a pull request

Run it on Fable 5.2, in a new session that did not write the package.

```text
Review pull request <number> of this repository before I merge it. Read
docs/demo-plan.md first: the pull request builds one package of it. Do not edit,
commit, push, approve or merge anything.

Check, against the code and not only the diff:
- it builds what the plan says for its package, and implements the contracts as
  written (or says where it does not, and why);
- it touches only the files its package owns, and adds only to the shared files;
- it breaks nothing that another package or a later one relies on, including
  tests of other panes that read its texts;
- it is rebased on the latest main, and its tests pass there (run them:
  pixi run -e app test, pixi run -e app ui-unit, pixi run -e app ui-test);
- for the UI: the page is usable by a person, and the words and colours come from
  lib/words.js and lib/ui/.

Report: a verdict in one line (merge / merge after fixes / do not merge), then the
findings ranked, each with its evidence (file:line) and the fix. Keep it short.
```
