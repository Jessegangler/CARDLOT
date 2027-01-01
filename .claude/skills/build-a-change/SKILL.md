---
name: build-a-change
description: How to change CARDLOT's code, from a new branch to an open pull request, and how much to test. Open it before your first change in a session.
---

# Build a change

How the code itself is written is in `CONTRIBUTING.md`: read it before your first change.

1. **Start** from the latest default branch, on a branch of your own: `<who>/<short-topic>`, or the name your tool gives you.
2. **Someone has a pull request open in the same files?** The one that was open first goes first. Leave a comment on it, and
   build on its branch or wait. Is yours big, and without an issue? Open it early, as a draft.
3. **Know the cause before you fix a fault,** and fix that, not what it looks like.
4. **Change only what the task needs.** The server and its screen may come together. Field names follow what the
   views already use. Before you change or remove a field, find every screen that reads it.
5. **Keep it small:** one feature or fix, ideally under 400 changed lines, without lockfiles and made-up data. Split
   anything bigger into steps that each work by themselves.
6. **Test lightly** (below), look once at the screen you changed, and read your whole diff for real data, keys and leftovers.
7. **Did you change how something is run, laid out or done?** Change that line in the notes, in the same pull request.
8. **Merge the latest default branch into yours, and open the pull request.** It says what changed, why (the issue), one or
   two lines on what you checked, whether it is routine or needs a second look, and what is left. No test report.

Never force-push a branch that someone else works on. Then: `merge`, or `second-look` when it is on the list in `AGENTS.md`.
Stuck? Say so on the pull request. That is always fine.

## Changing these notes

The start page and these pages are all the next AI has, and every one of them costs tokens each time.

- **Change the line that is there.** Add one only when no line covers it. The new text replaces the old: no history, no dates.
- **Direction changed?** Take out everything the old one left behind, on every page, in the same pull request.
- **At the limit of 100 lines? Something goes out first.** A new page only for a job that comes back often.
- Give the reason in half a line when it isn't obvious, so a later AI knows when the rule no longer holds.

## How much to test

Jesse keeps testing light, to save tokens and time. This wins over an issue that asks for more. GitHub runs every check a
change needs. Run yours on Haiku or Sonnet: ask the person you work for before you use Opus for it.

| Your change | Run this, once, when it is done |
| --- | --- |
| **How it looks or reads** | Prettier on your files and the build. No tests |
| **Another small change** | The same, plus only the tests for the part you touched. On the server, Ruff and those tests |
| **Core or large:** what needs a second look, or changes across many screens | The tests for the part you touched, and the big scenario if it touches money, card counts or sales |

- **While you work,** run only the test you need. After a failure, run again what failed, not everything.
- **Write a new test only where a mistake would cost money, lose data or break an eBay rule.** Never delete or weaken a
  test to get a pass. Made-up data only.

```
cd backend && ruff format --check . && ruff check . && pytest -q tests/test_lots.py
cd frontend && npx prettier --check "src/**/*.{ts,tsx,css}" && npx vitest run src/features/home
cd frontend && npm run build                 # checks the types too
```

**The big scenario,** `pytest -q tests/test_big_scenario.py`, plays one made-up story: buy a lot, grade a card, work a card
show, take a return, sell to another state. The cards, the money, the tax and the profit must match figures worked out by hand.

- **Something doesn't add up?** If the right answer is clear, fix the app. If it isn't, ask the person you work for.
- **Never change an expected figure to make it pass,** unless the owners changed how something works.
- A new way to buy, sell or hold cards adds a step to this story, not a second scenario.

**Six made-up businesses,** `pytest -m six_businesses`, go from an empty CARDLOT to their year-end package. GitHub runs it
when a pull request says "Closes" or "Part of" an issue of Beta 2. Before a customer gets a new version, start "Six
businesses" by hand under Actions (`backend/cardlot/data/made_up_businesses/README.md`).

## When a person has to try it

That is Jaren, never Jesse. **Never open a testing issue per pull request.** Only what the checks can't show, and where a
mistake would cost money or lose data, gets a line or two on the one open issue labelled `needs-testing`: what to do, and
what should happen. Accounts, keys and approvals belong in the guides on the Connections page, not in a list.
