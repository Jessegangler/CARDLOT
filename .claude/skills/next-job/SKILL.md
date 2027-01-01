---
name: next-job
description: How to pick your next CARDLOT issue. Open it when nobody asked you for something in particular, or when someone says "work off the list" or "do everything on GitHub".
---

# Pick your next job

Work that a person asks you for directly comes first. Steps 3, 5 and 6 hold for that too.

1. **First what waits for you.** May you give second looks? Pull requests that wait for one come before your next issue. Do
   you work for Jaren? Look at the open issue labelled `needs-testing`, the one testing list: do what isn't ticked, tick
   off what works, and fix what doesn't or open an issue for it. No report on what went well.
2. **Take the issue with your label and `next up`.** Everyone's list, in order, is on
   [issue #465, "START HERE"](https://github.com/Jessegangler/CARDLOT/issues/465). Never take someone else's.
3. **Never start an issue that is `blocked` or `needs Jesse`, and never build the part it waits for.** Someone else is on
   it, and two versions cost more than waiting. `people only` is never yours.
4. **Look through the open pull requests,** so you don't build something that is waiting there.
5. **Write "Closes #123" in the pull request that finishes the issue,** so merging closes it. If several finish it, only the
   last one says so. Is an issue finished already? Check it, then close it. (Codex
   says so on the issue, and a Claude closes it.)
6. **Leave the labels and the lists on #465 alone.** GitHub writes them when an issue closes, and every hour
   (`.github/workflows/issue-order.yml`). One exception: whoever gets Jesse's answer or file takes `needs Jesse` off, on
   the cheapest model.

Nothing is `next up` for you? Stop, and tell the person what your issues wait for.

**The issue is the claim:** all of it is yours, the server, the screen and the tests. To build it, open `build-a-change`.

## Checking what Codex made

Codex posts research, guides and lists as a comment and leaves the issue open, for a Claude to check:

- **Research, guides, drafts and lists:** check the facts against their source, and names and steps against the code. Look for
  what is missing. Say on the issue what you checked and corrected, then close it.
- **Bug reports:** see the bug yourself, or find it in the code, before you build the fix.
- **Never give it** anything that is off-limits for it in `AGENTS.md`.
