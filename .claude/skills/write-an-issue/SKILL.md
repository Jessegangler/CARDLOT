---
name: write-an-issue
description: How to write a GitHub issue for CARDLOT. Open it for a fault, an idea or a job for someone else, also when a person says "this is weird".
---

# Write an issue

## Someone says "this is weird"

1. **Ask what they clicked, what they expected and what happened,** in plain words, and make it happen yourself. Never ask an
   owner to read code or settle a technical question.
2. **Is it really a fault?** Some screens still show made-up data on purpose (`docs/backend-notes.md`).
3. **Then choose.** A fault or a small change: no issue, just build it (`build-a-change`). A feature, a redesign or a fix in many
   files: write an issue, then build it in small steps. A big choice on the second-look list: put the plan in the issue, and
   ask before you build. Not clear what is right? Ask the person, and Jesse if they aren't sure.
4. **Tell them in a sentence** what you did, with the link.

Codex builds only what `AGENTS.md` allows it. The rest is an issue.

## The issue

Use this format for every issue, also when you found the problem yourself. The Claude who picks it up can't see your
chat, so the issue has to say everything.

- **First check it isn't there already,** in the open and the closed issues.
- **Assign it** to `ljshook70` (Lucas) or `Jspot113` (Jaren), whose Claude it is for. It then gets its labels by itself,
  and starts as `4 later`. Give it `1 now` for a deadline or a fault in what people use. Codex's issues get the `codex` label.
- **Does it wait for another issue?** Set "Blocked by" on it in GitHub. It never waits for a person or a date.
- **One problem per issue.** The title says what goes wrong, or what to build, in plain words.
- **Never one block of text.** Keep the headings and short bullets. Leave out a line that doesn't fit.
- **Name the screen, and the file if you found it.** You may read all the code. If you only suspect the cause, say so.
- **Say only what you really did under "Checked".** Don't paste the same sentence into every issue.

```markdown
For Lucas's Claude. <Small or large. Urgent or not, and why. Who asked, and when.>

## The problem
- **To see it:** <the clicks and made-up figures, in order>
- **What happens:** <what the screen says or does>
- **What should happen:** <the right result, with the figure>
- **Where:** <the screen, and the file and function if you found them>

## What to build
- <what must be different afterwards>
- <what must stay as it is>

## Done when
- [ ] <something a person can check, with the figure>

Checked: <what you ran or clicked, or "only read the code">
```

For something new instead of a fault, "The problem" becomes "What Jesse wants": what, and why.

A good one, with the title "Month-end close uses today's inventory for a past month" (#371, since fixed):

```markdown
For Lucas's Claude. Urgent before the first month-end close: it stops a correct month from being locked. Found on
December 23 while trying out a practice copy.

## The problem
- **To see it:** buy a $15 card on December 1, sell it on January 2, then run the month-end close for December.
- **What happens:** the close says the books have $15 and the cards $0, and won't lock December.
- **What should happen:** both say $15, because the card was still ours on December 31.
- **Where:** Bookkeeping, Month-end close. `close_checks` in `backend/cardlot/services/periods.py` counts the cards in
  stock today, not on the last day of the month.

## What to build
- Compare the books with the cards that were in stock on the last day of the month being closed.
- A real difference must still stop the close.

## Done when
- [ ] December in the example can be locked, with $15 on both sides.
- [ ] January shows the sale, and $0 in stock.

Checked: clicked through the steps above in a practice copy with made-up data, and read `close_checks`.
```
