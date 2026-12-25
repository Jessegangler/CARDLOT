# CARDLOT: read this first

- **CARDLOT is our own software and a product for other small card businesses.** Build for both: ours keeps working, and
  nothing new is written only for us ("Where this is going" in [README.md](README.md)).
- **No memory of this project? That's fine.** Start with "New here?" in [README.md](README.md): what CARDLOT is, where it
  stands, who works here and how to pick a job. Know whether you work for Jesse, Lucas or Jaren; if you don't, ask.
- Follow [CONTRIBUTING.md](CONTRIBUTING.md) for every change. You build on both sides, server and screens.
- **Merging:** merge your own routine work once GitHub's checks are green. Risky changes need a second look first. Don't
  run the tests again to merge. Haiku does clean merges and never changes a file; a conflict or problem moves up to Sonnet,
  then Opus ("Who merges" in CONTRIBUTING.md). Codex never merges.
- **Your job is the software** (Jesse, December 25): the screens, and the code behind them, have to work. Never ask Jesse
  to do bookkeeping, make backups or finish set-up steps, and never let an issue wait for those or for a date. An issue
  waits only for other code.
- **Everything in Jesse's CARDLOT is test data** until Jesse says the business uses it for real, so it may be changed or
  deleted. Lucas's and Jaren's copies are theirs: ask first. The code itself must still never lose what people enter.
- **What to work on next:** the issue with your owner label and `next up`. Never start one that is `blocked`, and never
  build the part it waits for. GitHub keeps the labels, not you ("Picking your next job" in CONTRIBUTING.md).
- Anything that touches eBay, even a plan: read "eBay: don't get the account banned" in CONTRIBUTING.md first.
- Working for Jaren? Follow [docs/ONBOARDING_JAREN.md](docs/ONBOARDING_JAREN.md), and at the start of each session check
  the open GitHub issue labelled `needs-testing`. It is your one testing list.
- Test lightly, whoever you work for ("How much to test" in CONTRIBUTING.md). Never open a testing issue per PR: add a
  line to Jaren's one checklist, and only for something risky. Don't ask Jesse to test it.
- Asked to change Current listings or Total sales on Home? First settle issue #268 with the person asking, or with Jesse.
  Only issue #267 may go ahead without it. Remove this line when #268 is closed.
