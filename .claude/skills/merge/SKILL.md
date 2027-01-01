---
name: merge
description: How to merge a pull request in CARDLOT. Open it before you merge anything, also a clean one.
---

# Merge a pull request

**Start on Haiku.** Haiku merges what goes through cleanly, and never changes a file. Anything else moves up (below).

1. **Codex wrote it?** Go to "Codex's pull requests".
2. **Look at the list of changed files,** not the whole change. Real names, orders, bank lines or keys in it? Don't merge.
   Say so on the pull request without repeating them, and tell the person you work for.
3. **Routine, or does it need a second look?** The list is on the start page, `AGENTS.md`. If it needs one, there has to be
   a yes on the pull request, from someone who may give it and didn't write the change. No yes? Don't merge: open
   `second-look`. A description that says "routine" doesn't count when the list says otherwise.
4. **Are GitHub's checks green?** They are the full test run, so don't run the tests again. GitHub picks the checks from the
   files that changed: "skipped" counts as green when the short check named `changes` is green, and a change to notes
   only (`.md`) has none. Still running? Do something else, and don't keep looking.
5. **Squash-merge it.** No review report. Did it finish an issue? "Closes #123" in the description closes it by itself.

Once a second look said yes, either of you may merge.

## When it doesn't go cleanly

| What | Who |
| --- | --- |
| A conflict, a red check, or anything odd | Haiku stops, and hands over what it found |
| A simple conflict or a small problem | Sonnet |
| What Sonnet can't do comfortably, or isn't sure about | Opus. No need to ask first |
| Nobody can tell what the author meant | The Claude who wrote it, with the question on the pull request |

- **Red check:** read the log of the one that failed, fix that, and run only that test. GitHub runs the rest after the push.
- **Conflict:** merge the default branch into the pull request's branch and keep what both sides meant. Never force-push.
- **After a fix** the checks must be green again. It needs a new second look only when the fix changed a risky part by more
  than keeping both sides.

## Codex's pull requests

Any Claude may merge them, on Sonnet or higher. Green checks are not enough:

- **Read every changed line.** Does it stay inside "Only for Codex" in `AGENTS.md`? Does it meet "Writing readable code" in
  `CONTRIBUTING.md`?
- **Something falls short? Fix it yourself** on Codex's branch, say on the pull request what you changed, and merge once the
  checks are green again. A fix to something risky still needs a second look.
- **Outside what Codex may change, or nearly a rewrite?** Don't patch it. Close it, say why, and put the job in an issue for
  a Claude.
