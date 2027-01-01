# How Home is laid out

For whoever changes Home (#439) or carries its patterns to the other screens (#457). Built in #456.

## The people: what Home expects

`homeTeam()` in `frontend/src/lib/team.ts` is the only place a screen gets the people from: a list of `{ id, name, color, active }`,
read from `GET /api/team` at sign-in (`backend/cardlot/services/team.py`). Everything works for 1 to 12 people.

- **Who has a board:** the owners, everyone with a login who may change to-dos, and anyone who still has something open.
  Who was switched off drops out once their to-dos are done or handed on; until then anyone may cross those off.
- **`active`** is false for who left. `teamToPick()` is the list without them: use it wherever a person is picked.
- **`id`** is what notes and to-dos are saved under (`owner`, `to_name`, `from_name`) and what `state.me` holds: the username
  with a capital first letter. A name can change. When two people have the same one, the server puts the
  `id` behind it.
- **`name`** may be long: it wraps, and is cut after two lines on a person's card. **`color`** needs to be readable on
  white.
- The view model (`homeVals`) turns each into a `HomeMember`: the open count, to-dos, notes, `isYou`, and the handlers.
  Exactly one is `isYou`, or none while nobody is picked. Components take `HomeMember`s and never look up people.
- Who may do what is decided in the view model and on the server, not by the layout: only the owner of a board uses its
  notes and to-dos, everyone can read every board, and a note that was given is its new owner's.

## Three layouts

`useScreenSize()` picks one by the width of the window. It is asked in code, because the order of the page differs and the
keyboard and screen readers follow that order.

|                                                            | Up to 4 people                                                                                             | 5 or more                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **Desktop**, from 1040 px (`HomeView.tsx`)                 | Every board open, one under the other (`TodoCard`). One person: the side boxes go in a row under the board | Your own board, then `TeamTabs` |
| **Tablet**, from 620 px, and **phone** (`HomeCompact.tsx`) | Your own board (`PersonBoard`), then `TeamTabs`                                                            | The same                        |

- **`TeamTabs`** shows a small card for every person, never behind a dropdown or off to the side, and one board under
  them. A card is also a place to drop a note (`data-board`).
- **Order on a phone:** what is up, my notes and to-dos, the team with "who's keeping up" (the bar on each card) and
  "this week", the figures, then calendar, sales, news and Sabo.
- **An empty board takes one line.** A long list shows its six most urgent to-dos and a "Show all" button.
- Each box is a component that stands alone, so #439 can leave one out or move it. The gaps come from the column, so
  nothing leaves a hole. Take a place out of `JumpTo` together with its part.
- The dates change both boxes at the top. The big number of Current listings stays what is listed now (#268).

## Notes, and what other screens can copy (#457)

- **Every drag has a button that does the same.** An open note has "Give to …", "Make it a to-do" and "Throw away"
  (`NoteActions`), on a desktop too.
- **Subjects (#515)** show only when the shop has some: a row to filter by above the boards (`NoteFilters`), and a row to pick
  one in an open note (`NoteSubject`). On a phone each is one line that slides.
- **On a touch screen only a grip drags.** A finger anywhere else scrolls the page. The small trash next to "+ Note" can
  be pressed or dropped on; the big can is the desktop's.
- **What you edit opens in the page,** at full width and with its buttons right under it, and never in a bar fixed to the
  bottom: that is where the keyboard is. `NoteEditor` scrolls itself into what `visualViewport` says is left. A long
  choice (twelve people) takes one line that slides, so the buttons stay in sight.
- **44 px to press**, also around something that has to look small (`::after` with a negative `inset`). Text fields are at
  least 16 px, or the iPhone zooms in.
- **Throwing away can be undone** for eight seconds, and the server is only told after that. When Home closes in between, the
  note is still there next time.
- **Two saves in a row: make the new thing first, delete the old one after.** If the first fails, the note goes back. If the
  second fails, both are there. Nothing typed is ever dropped because a save failed: the note opens again.
- **When what had the keyboard's focus disappears, the focus moves on** to what took its place (`useFocusIfLost`).
- **The first screen of a phone is for today's work.** What there is to look at comes after, with `JumpTo` to get there.

## Which boxes are on, and in what order (#439)

`homeBoxes.ts` has the list: every box, the permission it needs, and its place on a computer and on a phone or tablet. **A new
box goes there too.** `HomeView` and `HomeCompact` draw what `shownBoxes()` gives them.

- A box moves within its place. To-dos and sticky notes move together, because they are one card per person. A computer
  and a phone each keep their own order, and a box that is off is off on both.
- The server (`services/home_layout.py`) keeps each person's own choice, and what the owner set for a role. A lock means the
  role's counts. It never decides what someone may see: a box they may not have isn't offered, whatever is saved.
- While someone looks at CARDLOT as another person (#583) they see that person's Home, without "Change my Home". The server
  refuses to save it too.
- **More figures at the top** (`homeFigures.ts`): under the two boxes, only for who picked some. Each is a number another page
  already shows, with the permission that page needs. Cash and sales tax owed go by whose login asks, so they are a dash
  while someone looks at CARDLOT as another person.
- Current listings and Total sales can be hidden, but not moved.
