// View model for home: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

import { cardsFor } from "../../lib/goTo";
import { serverTime } from "../../lib/serverTime";
import { addDays, todayLocal } from "../performance/dateRange";
import { homeTeam } from "./homeTeam";
import { filterSubjects, loadSubjects, matchesSubject } from "./noteSubjectsApi";
import { addNote, addTodo, changeNote, changeTodo, deleteNote, loadBoard, taskOf } from "./todosApi";

/** The room a note needs while it is written, in pixels, so a new one opens inside its board. */
const NOTE_FORM_WIDTH = 236;
const NOTE_FORM_HEIGHT = 170;

/** Says what went wrong saving to the server; the board is loaded again so it shows what was really kept. */
function failed(logic, what) {
  return (error) => {
    logic.say((error instanceof Error ? error.message : "Something went wrong.") + " " + what);
    logic.loadHomeBoard();
  };
}

/** The name shown for someone; notes and to-dos are saved under their id. */
const nameOf = (id) => homeTeam().find((person) => person.id === id)?.name ?? id;

const isOnTeam = (id) => homeTeam().some((person) => person.id === id);

/** A note or to-do already on the server has a number; one being made on the screen has a text id. */
const saved = (id) => typeof id === "number";

export const homeMethods = {
  /** Every partner's to-dos and sticky notes, from the server (#149). Notes still being written or saved are only on
   * this screen, so they stay. */
  loadHomeBoard() {
    // The board works without the subjects, so failing to read them doesn't stop it.
    loadSubjects().then(
      (noteSubjects) => this.setState({ noteSubjects }),
      () => {},
    );
    return loadBoard().then(
      (board) =>
        this.setState({ tasks: board.tasks, notes: board.notes.concat(this.state.notes.filter((n) => !saved(n.id))) }),
      (error) => this.say(error instanceof Error ? error.message : "The to-do lists could not be loaded."),
    );
  },

  /** Opens a page from a link (see operations/history/historyLinks.ts): a screen, and its tab or card. */
  goToLink(link) {
    const s = this.state;
    const o = { screen: link.screen, menu: false, bell: false, cardSerial: link.card || "" };
    if (link.tab) o.tab = link.tab;
    if (link.screen === "inventory") o.cardsSearch = cardsFor(link);
    if (link.books) o.bk = link.books;
    if (link.ops) o.ops = Object.assign({}, s.ops, { tab: link.ops });
    if (link.screen === "sabo" && link.tab) o.sabo = Object.assign({}, s.sabo, { tab: link.tab });
    if (link.screen === "events") o.eventsPage = link.events ?? { tab: "all" };
    if (link.screen === "performance") o.perfPage = "overview";
    this.setState(o);
    window.scrollTo?.(0, 0);
  },

  /** Changes one sticky note. */
  setNote(id, change) {
    this.setState({ notes: this.state.notes.map((n) => (n.id === id ? Object.assign({}, n, change) : n)) });
  },

  /** Keeps a new note on the server, on the board it is on, and it gets its number. The server doesn't know who a note
   * that isn't given yet is for, so after a refresh you pick that again. */
  keepNote(note) {
    return addNote(Object.assign({}, note, { to: note.board })).then((kept) => {
      // Given or thrown away while it was being saved: this copy is one too many.
      if (!this.state.notes.some((n) => n.id === note.id)) return deleteNote(kept.id);
      this.setState({
        notes: this.state.notes.map((n) => (n.id === note.id ? Object.assign({}, n, { id: kept.id }) : n)),
      });
    });
  },

  /** Done writing: an empty note goes away, any other is saved on your own board until you give it. */
  finishNote(id) {
    const note = this.state.notes.find((n) => n.id === id);
    if (!note || !note.editing) return; // "Give to" may have moved the note already.
    const text = note.text.trim();
    if (!text) {
      this.setState({ notes: this.state.notes.filter((n) => n.id !== id) });
      if (saved(id)) deleteNote(id).catch(failed(this, "The note was not thrown away."));
      return;
    }
    this.setNote(id, { text, editing: false, fresh: false });
    if (saved(id))
      changeNote(id, { text, subject_id: note.subjectId ?? null }).catch(failed(this, "The note was not saved."));
    else this.keepNote(Object.assign({}, note, { text })).catch(failed(this, "The note was not saved."));
  },

  /** A new note on your own board, at this spot. It is for you until you say otherwise. */
  startNote(x, y) {
    const { me, noteFilter, noteSubjects } = this.state;
    // It takes the subject the boards are filtered to, or it would drop out of sight as soon as it is written.
    const filtered = noteSubjects.find((each) => each.id === noteFilter && !each.archived);
    this.setState({
      notes: this.state.notes.concat([
        {
          id: "n" + Date.now(),
          board: me,
          to: me,
          from: me,
          text: "",
          subjectId: filtered?.id ?? null,
          x,
          y,
          rot: Math.round(Math.random() * 6 - 3),
          editing: true,
          fresh: true,
        },
      ]),
    });
  },

  /** Pressing a board. The click that follows only starts a note if the press was on an empty spot and no note was
   * being written, because that click just finishes the open one. */
  pressBoard(e) {
    this.pressedEmptyBoard = e.target === e.currentTarget && !this.state.notes.some((n) => n.editing);
  },

  clickBoard(e, owner) {
    if (!this.pressedEmptyBoard) return;
    this.pressedEmptyBoard = false;
    const me = this.state.me;
    if (!isOnTeam(me)) {
      this.say("Pick your name at the top of the page first.");
      return;
    }
    if (me !== owner) {
      this.say("Write the note on your own board, then drag it to " + nameOf(owner) + "'s.");
      return;
    }
    const board = e.currentTarget,
      r = board.getBoundingClientRect(),
      k = r.width / (board.offsetWidth || r.width) || 1;
    this.startNote(
      Math.max(0, Math.min(board.offsetWidth - NOTE_FORM_WIDTH, (e.clientX - r.left) / k - 20)),
      Math.max(0, Math.min(board.offsetHeight - NOTE_FORM_HEIGHT, (e.clientY - r.top) / k - 20)),
    );
  },

  /** Puts a note you wrote on another partner's board. From then on it is theirs. Says why when it can't. */
  giveNote(id, partner, x = 20 + Math.random() * 60, y = 16 + Math.random() * 40) {
    const s = this.state,
      note = s.notes.find((n) => n.id === id),
      text = note.text.trim();
    if (note.from !== s.me) {
      this.say("You can only give away notes you wrote yourself.");
      return false;
    }
    if (note.to !== s.me && note.to !== partner) {
      this.say("This note is for " + nameOf(note.to) + ". Click it to change who it's for.");
      return false;
    }
    if (!text) {
      this.say("Write something on the note first.");
      return false;
    }
    // On the server a given note is a new one, for its new owner. Until that is kept it has a text id.
    const given = Object.assign({}, note, {
      id: "n" + Date.now(),
      board: partner,
      to: partner,
      text,
      x,
      y,
      editing: false,
      fresh: false,
      handedFrom: saved(id) ? id : note.handedFrom,
    });
    // The partner it is for hears of it in their bell, from the server (#149).
    this.setState({ notes: s.notes.filter((n) => n.id !== id).concat([given]) });
    this.keepNote(given)
      .then(() => (saved(id) ? deleteNote(id) : undefined))
      .catch((error) => {
        // Not given after all: the note goes back to its writer's board, so nothing is lost.
        this.setState({ notes: this.state.notes.filter((n) => n.id !== given.id).concat([note]) });
        failed(this, "The note was not given.")(error);
      });
    this.say("Sticky note left for " + nameOf(partner) + ".");
    return true;
  },

  /** Drags a note. Only the partner whose board it is on can. A press without moving opens a note you wrote. */
  dragNote(e, owner, id) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target && e.target.closest("textarea, button")) return;
    if (this.state.me !== owner) {
      this.say("Only " + nameOf(owner) + " can use " + nameOf(owner) + "'s sticky notes.");
      return;
    }
    e.preventDefault();
    const el = e.currentTarget,
      board = el.closest(".board");
    if (!board) return;
    const r = board.getBoundingClientRect(),
      k = r.width / (board.offsetWidth || r.width) || 1;
    const x0 = el.offsetLeft,
      y0 = el.offsetTop,
      sx = e.clientX,
      sy = e.clientY;
    let moved = false;
    el.classList.add("lift");
    el.style.pointerEvents = "none";
    // While a note is dragged it may leave its board (to the to-do list or the trash can), so let it show outside.
    const card = board.closest(".card");
    board.style.overflow = "visible";
    if (card) card.style.overflow = "visible";
    const trashCan = document.querySelector("[data-trash]");
    // The board under the pointer lights up when it is another partner's: letting go there gives them the note.
    let target = null;
    const lightUp = (under) => {
      const found = under && under.closest("[data-board]");
      const next = found && found !== board ? found : null;
      if (target && target !== next) target.classList.remove("boardTarget");
      if (next) next.classList.add("boardTarget");
      target = next;
    };
    const mv = (ev) => {
      const dx = (ev.clientX - sx) / k,
        dy = (ev.clientY - sy) / k;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      el.style.left = x0 + dx + "px";
      el.style.top = y0 + dy + "px";
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      if (trashCan) trashCan.classList.toggle("open", !!(under && under.closest("[data-trash]")));
      lightUp(under);
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      el.classList.remove("lift");
      el.style.pointerEvents = "";
      board.style.overflow = "";
      if (card) card.style.overflow = "";
      if (trashCan) trashCan.classList.remove("open");
      lightUp(null);
      const putBack = () => {
        el.style.left = x0 + "px";
        el.style.top = y0 + "px";
      };
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const todo = under && under.closest("[data-todo]"),
        tb = under && under.closest("[data-board]");
      const nx = Math.max(0, Math.min(board.offsetWidth - 150, x0 + (ev.clientX - sx) / k)),
        ny = Math.max(0, Math.min(board.offsetHeight - 70, y0 + (ev.clientY - sy) / k));
      const s = this.state;
      const note = s.notes.find((n) => n.id === id);
      if (!note) return; // It got its number from the server during the drag, and is drawn again where it was.
      if (!moved) {
        if (note.from === s.me && !note.editing) this.setNote(id, { editing: true });
        return;
      }
      if (under && under.closest("[data-trash]")) {
        // The metal trash can: a note is thrown away when it's done.
        this.setState({ notes: s.notes.filter((n) => n.id !== id), trashBump: (s.trashBump || 0) + 1 });
        this.say("Thrown away. Done!");
        if (saved(id)) deleteNote(id).catch(failed(this, "The note was not thrown away."));
        return;
      }
      if (todo && todo.getAttribute("data-todo") === owner) {
        if (note.to !== owner) {
          putBack();
          this.say("This note is for " + nameOf(note.to) + ". Drag it to " + nameOf(note.to) + "'s board.");
          return;
        }
        if (!note.text.trim()) {
          putBack();
          this.say("Write something on the note first.");
          return;
        }
        const tasks = Object.assign({}, s.tasks);
        const tempId = "t" + Date.now();
        tasks[owner] = tasks[owner].concat([
          { id: tempId, text: note.text, from: note.from, fromNote: true, due: "", askDue: true },
        ]);
        this.setState({ tasks, notes: s.notes.filter((n) => n.id !== id) });
        addTodo(owner, note.text, note.from, true)
          .then((todo) => {
            const now = Object.assign({}, this.state.tasks);
            now[owner] = now[owner].map((t) =>
              t.id === tempId ? Object.assign(taskOf(todo), { askDue: t.askDue }) : t,
            );
            this.setState({ tasks: now });
            return saved(id) ? deleteNote(id) : undefined;
          })
          .catch(failed(this, "The to-do was not saved."));
        this.say("Moved to " + nameOf(owner) + "'s to-do. Everyone can see it's being worked on.");
        return;
      }
      if (todo) {
        putBack();
        this.say("Drop the note on the sticky note board. Partners fill their own to-do list.");
        return;
      }
      if (tb === board) {
        el.style.left = nx + "px";
        el.style.top = ny + "px";
        this.setState({
          notes: s.notes
            .filter((n) => n.id !== id)
            .concat([Object.assign({}, note, { x: nx, y: ny, rot: Math.round(Math.random() * 8 - 4) })]),
        });
        const placed = this.state.notes.find((n) => n.id === id);
        if (saved(id) && placed)
          changeNote(id, { x: placed.x, y: placed.y, rot: placed.rot }).catch(failed(this, "The note was not moved."));
        return;
      }
      if (tb) {
        const partner = tb.getAttribute("data-board"),
          left = r.left + (x0 * k + ev.clientX - sx) - tb.getBoundingClientRect().left,
          top = r.top + (y0 * k + ev.clientY - sy) - tb.getBoundingClientRect().top;
        const given = this.giveNote(
          id,
          partner,
          Math.max(0, Math.min(tb.offsetWidth - 150, left / k)),
          Math.max(0, Math.min(tb.offsetHeight - 70, top / k)),
        );
        if (!given) putBack();
        return;
      }
      putBack();
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
  },

  /** Home: partner switcher, each partner's to-do list and sticky notes, highlights. */
  homeVals() {
    const s = this.state;
    // Trying the app as another partner is for testing. With real sign-in, you are only ever yourself. signInOn is null
    // until the server has answered.
    const canSwitchPartner = s.signInOn === false;
    const nobodyPicked = !isOnTeam(s.me);
    return {
      goTo: (link) => this.goToLink(link),
      refreshTodos: () => this.loadHomeBoard(),
      cardSerial: s.cardSerial || "",
      closeCardSerial: () => this.setState({ cardSerial: "" }),
      trashBump: s.trashBump || 0,
      meBtns: (canSwitchPartner ? homeTeam() : []).map(({ id: n, name, color }) => ({
        name,
        on: s.me === n ? "true" : "false",
        go: () => this.setState({ me: n, tryingAs: n }),
        style:
          "border-radius: 999px; padding: 4px 12px; font: 700 12px Inter; cursor: pointer; min-height: 32px; " +
          (s.me === n
            ? `border: 2px solid ${color}; background: ${color}; color: #fff; box-shadow: 0 0 12px ${color}`
            : "border: 2px solid var(--ink); background: var(--card); color: var(--ink)"),
      })),
      members: homeTeam().map(({ id: who, name, color }) => {
        const today = todayLocal(),
          MS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const setTask = (tid, o) => {
          const tasks = Object.assign({}, s.tasks);
          tasks[who] = tasks[who].map((t) => (t.id === tid ? Object.assign({}, t, o) : t));
          this.setState({ tasks });
        };
        const tasks = (s.tasks[who] ?? []).map((t) => {
          const od = t.due && t.due < today && !t.isDone,
            td = t.due === today;
          const dd = t.due ? MS[+t.due.slice(5, 7) - 1] + " " + +t.due.slice(8, 10) : "";
          return {
            id: t.id,
            text: t.text,
            overdue: od,
            dueToday: td && !t.isDone,
            doneToday: !!t.isDone && (!t.doneAt || todayLocal(serverTime(t.doneAt)) === today),
            from: nameOf(t.from || ""),
            fromNote: !!t.fromNote,
            askDue: !!t.askDue,
            hasDue: !!t.due && !t.askDue,
            dueText: od ? "Overdue since " + dd : td ? "Due today" : "Due " + dd,
            dueBg: od ? "#fee2e2" : td ? "#fdecd3" : "#eef0f4",
            dueFg: od ? "#991b1b" : td ? "#8a4b00" : "#39415a",
            due: t.due || "",
            isDone: !!t.isDone,
            isDoneS: t.isDone ? "true" : "false",
            boxMark: t.isDone ? "✓" : "",
            boxStyle:
              "flex: none; width: 22px; height: 22px; margin-top: 1px; border-radius: 6px; cursor: pointer; padding: 0; font: 800 14px Inter; line-height: 1; border: 2px solid " +
              (t.isDone ? "#1f9d55" : "#9aa3b8") +
              "; background: " +
              (t.isDone ? "#1f9d55" : "#fff") +
              "; color: #fff",
            canEdit: s.me === who && !t.askDue && !t.isDone,
            edit: () => setTask(t.id, { askDue: true }),
            formTitle: t.fromNote ? "New from " + nameOf(t.from) + "'s sticky note" : "Edit task",
            textStyle: t.isDone
              ? "text-decoration: line-through; text-decoration-thickness: 2px; text-decoration-color: #d7263d; color: #9aa3b8; transition: color .3s"
              : "",
            dueOpts: [
              ["Today", 0],
              ["Tomorrow", 1],
              ["In 3 days", 3],
              ["Next week", 7],
            ].map(([l, n]) => ({
              l,
              go: () => setTask(t.id, { due: addDays(today, n) }),
              style:
                "border: 2px solid #c9a227; border-radius: 999px; padding: 4px 12px; font: 700 12px Inter; cursor: pointer; min-height: 34px; background: " +
                (t.due === addDays(today, n) ? "#8a6d1a" : "#fff") +
                "; color: " +
                (t.due === addDays(today, n) ? "#fff" : "#6b5200"),
            })),
            pickDate: (e) => setTask(t.id, { due: e.target.value }),
            setText: (e) => setTask(t.id, { text: e.target.value }),
            save: () => {
              if (!t.due) {
                this.say("Pick a finish-by date first.");
                return;
              }
              setTask(t.id, { askDue: false });
              if (saved(t.id))
                changeTodo(t.id, { text: t.text, due: t.due }).catch(failed(this, "The to-do was not saved."));
            },
            done: () => {
              if (s.me !== who) {
                this.say("Only " + name + " can cross off " + name + "'s tasks.");
                return;
              }
              setTask(t.id, { isDone: !t.isDone, doneAt: t.isDone ? undefined : new Date().toISOString() });
              if (saved(t.id)) changeTodo(t.id, { done: !t.isDone }).catch(failed(this, "It was not saved."));
              if (!t.isDone) this.say(name + " crossed off: " + t.text);
            },
          };
        });
        const notes = s.notes
          .filter((n) => n.board === who && (n.editing || matchesSubject(n.subjectId, s.noteFilter)))
          .map((n) => {
            const L = n.text.length,
              w = n.editing ? NOTE_FORM_WIDTH : Math.max(130, Math.min(240, 110 + L * 1.4)),
              fs = L < 50 ? 15 : L < 120 ? 13 : 11.5;
            return {
              id: n.id,
              text: n.text,
              byline: n.to === who ? "— " + nameOf(n.from) : "For " + nameOf(n.to) + " · not given yet",
              editing: !!n.editing,
              subject: s.noteSubjects.find((each) => each.id === n.subjectId)?.name ?? "",
              // Nothing to pick in a shop with no subjects. A note keeps one that was archived until another is picked.
              subjectChoices: s.noteSubjects.some((each) => !each.archived)
                ? [{ id: null, name: "No subject" }]
                    .concat(s.noteSubjects.filter((each) => !each.archived || each.id === n.subjectId))
                    .map((each) => ({
                      name: each.name,
                      on: (n.subjectId ?? null) === each.id,
                      pick: () => this.setNote(n.id, { subjectId: each.id }),
                    }))
                : [],
              forChoices: [...homeTeam()]
                .sort((one, other) => Number(other.id === who) - Number(one.id === who))
                .map((person) => ({
                  id: person.id,
                  label: person.id === who ? "Me" : person.name,
                  on: n.to === person.id,
                  pick: () => this.setNote(n.id, { to: person.id }),
                })),
              giveTo: n.to === who ? "" : nameOf(n.to),
              give: () => this.giveNote(n.id, n.to),
              cls: (n.fresh ? "dayPop" : "") + (s.me === who ? "" : " stickyLocked"),
              style:
                // Never past the right edge: boards are narrower on a small screen than where the note was placed.
                "left: max(0px, min(" +
                n.x +
                "px, 100% - " +
                w +
                "px)); top: " +
                n.y +
                "px; width: " +
                w +
                "px; font-size: " +
                fs +
                "px; transform: rotate(" +
                (n.rot || 0) +
                "deg); transform-origin: bottom right",
              down: (e) => this.dragNote(e, who, n.id),
              setText: (e) => this.setNote(n.id, { text: e.target.value }),
              finish: () => this.finishNote(n.id),
            };
          });
        return {
          id: who,
          name,
          color,
          isYou: s.me === who,
          youTag: s.me === who ? "(you)" : "",
          count: tasks.filter((t) => !t.isDone).length,
          tasks,
          notes,
          noteHint:
            s.me === who
              ? "Click your board to write a note"
              : (notes.length ? notes.length + (notes.length === 1 ? " note · " : " notes · ") : "") +
                "🔒 only " +
                name +
                " can use this",
          pressBoard: (e) => this.pressBoard(e),
          clickBoard: (e) => this.clickBoard(e, who),
          boardCls: s.me === who ? "board boardMine" : "board",
          dropHint:
            s.me === who
              ? "Drag a sticky note up here to take it on."
              : "Only " + name + " can move notes into this list.",
          // While testing, nobody is picked at first: whoever clicks a recap note is then taken to be its owner.
          canOpenRecap: s.me === who || (canSwitchPartner && nobodyPicked),
        };
      }),
      noteFilters: s.noteSubjects.length
        ? [
            { id: "all", name: "All" },
            { id: "none", name: "No subject" },
          ]
            .concat(
              filterSubjects(
                s.noteSubjects,
                s.notes.map((n) => n.subjectId),
              ),
            )
            .map((each) => ({
              name: each.name + (each.archived ? " (archived)" : ""),
              on: s.noteFilter === each.id,
              pick: () => this.setState({ noteFilter: each.id }),
            }))
        : [],
      isHome: s.screen === "home",
      // A recap's sticky note opens Performance, Goals with that recap playing (PerformanceView.tsx).
      openRecap: (period, viewer) =>
        this.setState({ screen: "performance", perfPage: "goals", recapToOpen: { period, viewer } }),
      recapToOpen: s.recapToOpen,
      recapOpened: () => this.setState({ recapToOpen: null }),
    };
  },
};
