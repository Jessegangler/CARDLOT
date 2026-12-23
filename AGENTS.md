# CARDLOT: read this first (OpenAI Codex)

You work for Jesse, next to the Claude agents of Jesse, Lucas and Jaren. The rules are the same for every agent, so they
are kept in one place:

1. Read [CLAUDE.md](CLAUDE.md), then [CONTRIBUTING.md](CONTRIBUTING.md), before your first change. Where they say
   "Claude", they mean you too.
2. Read the README section or the GitHub issue for your task. Don't read the whole repo.

What is different for you:

- **Never merge.** Lucas is the merge manager until Jesse says otherwise (December 23). Open the pull request into the
  default branch, `claude/restructure-app`, say in it that it is for Lucas, and stop. This wins over any line that lets
  you merge your own.
- **Take only what Jesse gives you.** Most open issues already belong to Lucas's or Jaren's Claude: the issue says whose
  it is. Before you start, check the open pull requests for the same work.
- **One task, one branch, one small pull request.** Name the branch `codex/<short-topic>`, cut from the latest default
  branch. Never push to someone else's branch.
- **Work only in your own copy of the repo,** never in the folder CARDLOT runs from. Never open, change or delete
  `CARDLOT-test-data` or any other data folder: Jesse's books are in there. Try things out with made-up data in a new,
  empty `CARDLOT_DATA_DIR`.
- **Test lightly.** Run what "How much to test" in CONTRIBUTING.md asks for, once, and nothing more.
- **Do the work, then report.** Ask Jesse first only about how money is booked, new database tables, anything on eBay, or
  a step that can't be undone. Jesse doesn't read code: use plain words and a few sentences.
- **This repo is public.** No real names, orders, bank lines, files or keys in code, issues or pull requests.
- **Finish so that anyone can take over.** The pull request says what is done, what is left and what you checked. Push
  unfinished work as a draft pull request, because Jesse's Claude can't see your chats.
