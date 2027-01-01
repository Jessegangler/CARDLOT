---
name: second-look
description: How to ask for a second look at a risky CARDLOT change, and how to give one. Open it when a change is on the "second look" list in AGENTS.md, or when you are asked to review one.
---

# The second look

What needs one, and who may give it, is on the start page, `AGENTS.md`. One yes is enough.

**The session that wrote a change never gives its second look,** because it believes its own reasons.

## To ask for one

1. Write "Needs a second look:" and why at the top of the pull request, and where to look first.
2. Request a review from `ljshook70`, and go on with other work.
3. **Did Lucas's Claude write it?** Start a fresh Opus session instead, so nobody waits for Jesse's Claude. It didn't
   write any of the change and didn't see the chat it was written in. It gets the pull request and the issue. Only a
   change to the rules still goes to Jesse or Jesse's Claude.

It is a small delay, not a mark against the work.

## To give one

1. **Read the issue, the description and the risky part of the change,** not every line around it. Make up your own mind.
2. **Look for what the author didn't think of:** another way in, a second business, an old version of the data, the same
   request sent twice, a step that fails halfway.
3. **Run one test yourself only for a particular doubt** that GitHub's checks don't answer.
4. **Write on the pull request** that this is the independent second look, what you read, and your yes or what must change.

After the yes, and with GitHub's checks green, either of you merges (`merge`).
