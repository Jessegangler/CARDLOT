// View model for home: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

import { cardsFor } from "../../lib/goTo";
import { serverTime } from "../../lib/serverTime";
import { canBePicked, homeTeam, loadTeam, nameOf } from "../../lib/team";
import { can } from "../../lib/whoIsIn";
import { addDays, todayLocal } from "../performance/dateRange";
import { filterSubjects, loadSubjects, matchesSubject } from "./noteSubjectsApi";
import { loadHomeSettings } from "./homeLayoutApi";
import { addNote, addTodo, changeNote, changeTodo, deleteNote, loadBoard, taskOf } from "./todosApi";

/** The room a note needs while it is written, in pixels, so a new one opens inside its board. */
const NOTE_FORM_WIDTH = 236;
const NOTE_FORM_HEIGHT = 230;
/** How long a thrown away note can be brought back. Only then is it deleted on the server, so closing the page in
 * between keeps it. */
const UNDO_MS = 8000;

/** Says what went wrong saving to the server; the board is loaded again so it shows what was really kept. */
function failed(logic, what) {
  return (error) => {
    logic.say(wordsOf(error) + " " + what);
    logic.loadHomeBoard();
  };
}

const isOnTeam = (id) => homeTeam().some((person) => person.id === id);

const wordsOf = (error) => (error instanceof Error ? error.message : "Something went wrong.");

/** What is written on a note and its subject, to see whether it changed since it was saved. */
const contentOf = (note) => note.text.trim() + "\n" + (note.subjectId ?? "");

/** A note or to-do already on the server has a number; one being made on the screen has a text id. */
const saved = (id) => typeof id === "number";

export const homeMethods = {
  /** The team, and everyone's to-dos and sticky notes, from the server (#149). Notes still being written or saved are
   * only on this screen, so they stay. */
  loadHomeBoard() {
    // The board works without the subjects, so failing to read them doesn't stop it.
    loadSubjects().then(
      (noteSubjects) => this.setState({ noteSubjects }),
      () => {},
    );
    return Promise.all([loadBoard(), loadTeam()]).then(
      ([board]) => {
        const { notes, thrownNote } = this.state;
        // What is being written here is newer than what the server has.
        const newest = (kept) => notes.find((n) => n.id === kept.id && n.editing) ?? kept;
        this.setState({
          tasks: board.tasks,
          notes: board.notes
            .filter((n) => n.id !== thrownNote?.id)
            .map(newest)
            .concat(notes.filter((n) => !saved(n.id))),
        });
      },
      (error) => this.say(error instanceof Error ? error.message : "The to-do lists could not be loaded."),
    );
  },

  /** Which boxes this person has on Home, and in what order. */
  loadHomeSettings() {
    return loadHomeSettings().then(
      (homeSettings) => this.setState({ homeSettings }),
      () => undefined, // Without an answer, Home has every box, and no button to change that.
    );
  },

  /** Opens a page from a link (see operations/history/historyLinks.ts): a screen, and its tab or card. */
  goToLink(link) {
    const s = this.state;
    const o = { screen: link.screen, menu: false, bell: false, cardSerial: link.card || "" };
    if (link.tab) o.tab = link.tab;
    if (link.settings) Object.assign(o, { settingsTab: link.settings, connect: link.connect ?? null });
    if (link.screen === "inventory") o.cardsSearch = cardsFor(link);
    if (link.open) o[`${link.open}Open`] = true; // a window over that page: "spreadsheet", "purchase" or "sale"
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
      this.setNote(note.id, { id: kept.id, saving: undefined, kept: contentOf(note) });
      // Changed and closed while it was being saved. One that is still open is saved when it closes.
      if (!this.state.notes.some((n) => n.id === kept.id && n.editing)) this.saveNote(kept.id);
      return undefined;
    });
  },

  /** Saves what a note says and its subject, if that changed. Can't it be saved? Then the note opens again with the words
   * still in it. */
  saveNote(id) {
    const note = this.state.notes.find((n) => n.id === id),
      text = note?.text.trim();
    if (!text || contentOf(note) === note.kept || note.saving) return;
    const notSaved = (error) => {
      this.setNote(id, { editing: true, saving: undefined, kept: undefined });
      this.say(wordsOf(error) + " The note was not saved.");
    };
    if (saved(id)) {
      this.setNote(id, { kept: contentOf(note) });
      changeNote(id, { text, subject_id: note.subjectId ?? null }).catch(notSaved);
    } else {
      this.setNote(id, { saving: true });
      this.keepNote(Object.assign({}, note, { text })).catch(notSaved);
    }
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
    this.saveNote(id);
  },

  /** Closes whatever note is open, and saves it. */
  closeNotes() {
    for (const note of this.state.notes) {
      if (note.editing) this.finishNote(note.id);
      else if (note.open) this.setNote(note.id, { open: false });
    }
  },

  /** Opens a note on your own board: to write in when it is yours, and otherwise to read whole and use. */
  openNote(id) {
    const note = this.state.notes.find((n) => n.id === id);
    if (!note || !this.mayUse(note.board) || note.editing) return;
    this.closeNotes();
    if (note.from === this.state.me) this.setNote(id, { editing: true, kept: saved(id) ? contentOf(note) : note.kept });
    else this.setNote(id, { open: true });
  },

  /** Only the person whose board it is uses the notes on it. Says so to anyone else. The server checks it too. */
  mayUse(owner) {
    if (!can("team")) return false;
    if (this.state.me === owner) return true;
    this.say("Only " + nameOf(owner) + " can use " + nameOf(owner) + "'s sticky notes.");
    return false;
  },

  /** Takes a note off your board, with a moment to change your mind. */
  throwAwayNote(id) {
    const note = this.state.notes.find((n) => n.id === id);
    if (!note || !this.mayUse(note.board)) return;
    this.deleteThrownNote(); // The one before this can't come back any more.
    this.setState({
      notes: this.state.notes.filter((n) => n.id !== id),
      trashBump: (this.state.trashBump || 0) + 1,
      thrownNote: note.text.trim() || saved(id) ? note : null,
    });
    this._thrownTimer = setTimeout(() => this.deleteThrownNote(), UNDO_MS);
  },

  /** The moment to change your mind is over. */
  deleteThrownNote() {
    clearTimeout(this._thrownTimer);
    const note = this.state.thrownNote;
    if (!note) return;
    this.setState({ thrownNote: null });
    if (saved(note.id)) deleteNote(note.id).catch(failed(this, "The note was not thrown away."));
  },

  bringBackNote() {
    clearTimeout(this._thrownTimer);
    const note = this.state.thrownNote;
    if (!note) return;
    const back = Object.assign({}, note, { editing: false, open: false, saving: undefined });
    this.setState({ thrownNote: null, notes: this.state.notes.concat([back]) });
    // It may have been thrown away before what was typed was saved.
    if (note.editing || !saved(note.id)) this.saveNote(note.id);
  },

  /** Makes a note on your own board a to-do. The to-do is saved first and the note deleted after, so whichever fails,
   * the words are still there. Gives back whether it could. */
  takeNote(id) {
    const note = this.state.notes.find((n) => n.id === id);
    if (!note || !this.mayUse(note.board)) return false;
    const owner = note.board,
      text = note.text.trim();
    if (note.to !== owner) {
      this.say("This note is for " + nameOf(note.to) + ". Give it to " + nameOf(note.to) + " instead.");
      return false;
    }
    if (!text) {
      this.say("Write something on the note first.");
      return false;
    }
    const key = "t" + Date.now();
    const changeTasks = (change) =>
      this.setState({ tasks: Object.assign({}, this.state.tasks, { [owner]: change(this.state.tasks[owner] ?? []) }) });
    changeTasks((tasks) =>
      tasks.concat([{ id: key, key, text, from: note.from, fromNote: true, due: "", askDue: true }]),
    );
    this.setState({ notes: this.state.notes.filter((n) => n.id !== id) });
    addTodo(owner, text, note.from, true).then(
      (todo) => {
        // Its words or day may have been filled in before the server answered.
        const typed = this.state.tasks[owner].find((t) => t.key === key);
        const kept = Object.assign(taskOf(todo), typed, { id: todo.id });
        changeTasks((tasks) => tasks.filter((t) => t.key !== key && t.id !== todo.id).concat([kept]));
        if (typed && !typed.askDue)
          changeTodo(todo.id, { text: typed.text, due: typed.due, done: !!typed.isDone }).catch(
            failed(this, "The to-do was not saved."),
          );
        if (saved(id)) deleteNote(id).catch(failed(this, "The to-do is saved, but its note is still on your board."));
      },
      (error) => {
        changeTasks((tasks) => tasks.filter((t) => t.key !== key));
        const back = Object.assign({}, note, { open: false, saving: undefined });
        this.setState({ notes: this.state.notes.filter((n) => n.id !== id).concat([back]) });
        this.say(wordsOf(error) + " The note is still here.");
      },
    );
    this.say("Moved to " + nameOf(owner) + "'s to-do. Everyone can see it's being worked on.");
    return true;
  },

  /** A new note on your own board, at this spot. It is for you until you say otherwise. */
  startNote(x = 20 + Math.random() * 60, y = 16 + Math.random() * 40) {
    this.closeNotes();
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
    if (!this.pressedEmptyBoard || !can("team")) return;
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
    if (!canBePicked(partner)) {
      this.say(nameOf(partner) + " can't be given notes any more. Pick someone else.");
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
      saving: true,
      handedFrom: saved(id) ? id : note.handedFrom,
    });
    // The partner it is for hears of it in their bell, from the server (#149).
    this.setState({ notes: s.notes.filter((n) => n.id !== id).concat([given]) });
    this.keepNote(given).then(
      () => {
        if (saved(id)) deleteNote(id).catch(failed(this, "It is given, but your copy is still on your board."));
      },
      (error) => {
        // Not given after all: the note goes back to its writer's board, so nothing is lost.
        const back = Object.assign({}, note, { saving: undefined });
        this.setState({ notes: this.state.notes.filter((n) => n.id !== given.id).concat([back]) });
        failed(this, "The note was not given.")(error);
      },
    );
    this.say("Sticky note left for " + nameOf(partner) + ".");
    return true;
  },

  /** Drags a note. Only the partner whose board it is on can. A press without moving opens it. On a phone or tablet the
   * notes are in a row, without a place of their own: there only the grip drags (NoteCard.tsx). */
  dragNote(e, owner, id) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target && e.target.closest("textarea, button:not(.noteText)")) return;
    if (!this.mayUse(owner)) return;
    e.preventDefault();
    const el = e.currentTarget.closest("[data-note]"),
      board = el.closest("[data-board]");
    if (!board) return;
    const isInRow = !board.classList.contains("board");
    const r = board.getBoundingClientRect(),
      k = isInRow ? 1 : r.width / (board.offsetWidth || r.width) || 1;
    const place = el.getBoundingClientRect();
    let x0 = isInRow ? place.left : el.offsetLeft,
      y0 = isInRow ? place.top : el.offsetTop;
    const sx = e.clientX,
      sy = e.clientY;
    let moved = false;
    if (isInRow) {
      Object.assign(el.style, { position: "fixed", width: place.width + "px", left: x0 + "px", top: y0 + "px" });
      // The Night game theme blurs behind the card, and then "fixed" counts from the card and not from the screen.
      const pinned = el.getBoundingClientRect();
      x0 += place.left - pinned.left;
      y0 += place.top - pinned.top;
    }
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
    const letGo = () => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      el.classList.remove("lift");
      el.style.pointerEvents = "";
      board.style.overflow = "";
      if (card) card.style.overflow = "";
      if (trashCan) trashCan.classList.remove("open");
      lightUp(null);
      if (isInRow) Object.assign(el.style, { position: "", width: "", left: "", top: "" });
    };
    const putBack = () => {
      if (isInRow) return;
      el.style.left = x0 + "px";
      el.style.top = y0 + "px";
    };
    // The phone took over the finger, for example when a call comes in.
    const cancel = () => {
      letGo();
      putBack();
    };
    const up = (ev) => {
      letGo();
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const todo = under && under.closest("[data-todo]"),
        tb = under && under.closest("[data-board]");
      const nx = Math.max(0, Math.min(board.offsetWidth - 150, x0 + (ev.clientX - sx) / k)),
        ny = Math.max(0, Math.min(board.offsetHeight - 70, y0 + (ev.clientY - sy) / k));
      const s = this.state;
      const note = s.notes.find((n) => n.id === id);
      if (!note) return; // It got its number from the server during the drag, and is drawn again where it was.
      if (!moved) {
        this.openNote(id);
        return;
      }
      if (under && under.closest("[data-trash]")) {
        // The metal trash can: a note is thrown away when it's done.
        this.throwAwayNote(id);
        return;
      }
      if (todo && todo.getAttribute("data-todo") === owner) {
        if (!this.takeNote(id)) putBack();
        return;
      }
      if (todo) {
        putBack();
        this.say("Drop the note on the sticky note board. Partners fill their own to-do list.");
        return;
      }
      if (tb === board && !isInRow) {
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
      if (tb && tb !== board && !tb.classList.contains("board")) {
        // Dropped on someone's card, or on a row of notes: there a note has no place to keep.
        if (!this.giveNote(id, tb.getAttribute("data-board"))) putBack();
        return;
      }
      if (tb && tb !== board) {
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
    window.addEventListener("pointercancel", cancel);
  },

  /** Home: partner switcher, each partner's to-do list and sticky notes, highlights. */
  homeVals() {
    const s = this.state;
    // Trying the app as another partner is for testing. With real sign-in, you are only ever yourself. signInOn is null
    // until the server has answered.
    const canSwitchPartner = s.signInOn === false;
    const nobodyPicked = !isOnTeam(s.me);
    const team = homeTeam();
    return {
      goTo: (link) => this.goToLink(link),
      refreshTodos: () => this.loadHomeBoard(),
      cardSerial: s.cardSerial || "",
      closeCardSerial: () => this.setState({ cardSerial: "" }),
      homeSettings: s.homeSettings,
      changeHomeSettings: (homeSettings) => this.setState({ homeSettings }),
      trashBump: s.trashBump || 0,
      meBtns: (canSwitchPartner && (team.length > 1 || nobodyPicked) ? team : []).map(({ id: n, name, color }) => ({
        name,
        on: s.me === n ? "true" : "false",
        go: () => this.setState({ me: n, tryingAs: n }),
        style:
          "border-radius: 999px; padding: 4px 12px; font: 700 12px Inter; cursor: pointer; min-height: 32px; " +
          (s.me === n
            ? `border: 2px solid ${color}; background: ${color}; color: #fff; box-shadow: 0 0 12px ${color}`
            : "border: 2px solid var(--ink); background: var(--card); color: var(--ink)"),
      })),
      members: team.map(({ id: who, name, color, active }) => {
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
            key: t.key,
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
            canEdit: can("team") && s.me === who && !t.askDue && !t.isDone,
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
            canCrossOff: can("team"),
            done: () => {
              // What someone left behind can be crossed off by the others.
              if (s.me !== who && active) {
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
          .filter((n) => n.board === who && (n.editing || n.open || matchesSubject(n.subjectId, s.noteFilter)))
          .map((n) => {
            const L = n.text.length,
              isActive = !!(n.editing || n.open),
              w = isActive ? NOTE_FORM_WIDTH : Math.max(130, Math.min(240, 110 + L * 1.4)),
              fs = L < 50 ? 15 : L < 120 ? 13 : 11.5;
            return {
              id: n.id,
              text: n.text,
              byline: n.to === who ? "— " + nameOf(n.from) : "For " + nameOf(n.to) + " · not given yet",
              editing: !!n.editing,
              isActive,
              isMine: s.me === who,
              isFromOther: n.from !== who,
              fromName: nameOf(n.from),
              fromColor: team.find((person) => person.id === n.from)?.color,
              openIt: () => this.openNote(n.id),
              save: () => this.saveNote(n.id),
              close: () => this.closeNotes(),
              // Not one that is still to be given to someone else, and not with the to-dos off: it would drop out of sight.
              takeOn:
                n.to === who && !s.homeSettings?.layout.hidden.includes("todos") ? () => this.takeNote(n.id) : null,
              throwAway: () => this.throwAwayNote(n.id),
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
              forChoices: team
                .filter((person) => person.active || person.id === who)
                .sort((one, other) => Number(other.id === who) - Number(one.id === who))
                .map((person) => ({
                  id: person.id,
                  label: person.id === who ? "Me" : person.name,
                  on: n.to === person.id,
                  pick: () => this.setNote(n.id, { to: person.id }),
                })),
              giveTo: n.to === who ? "" : nameOf(n.to),
              give: () => this.giveNote(n.id, n.to),
              cls: (n.fresh ? "dayPop" : "") + (s.me === who ? "" : " stickyLocked") + (isActive ? " noteActive" : ""),
              style:
                // Never past the right edge: boards are narrower on a small screen than where the note was placed.
                "left: max(0px, min(" +
                n.x +
                "px, 100% - " +
                w +
                "px)); top: " +
                // One that opens near the bottom moves up, so its buttons are on the board.
                (isActive ? `max(0px, min(${n.y}px, 100% - var(--open-note)))` : n.y + "px") +
                "; width: " +
                w +
                "px; font-size: " +
                fs +
                "px; transform: rotate(" +
                (n.rot || 0) +
                "deg); transform-origin: bottom right",
              down: (e) => this.dragNote(e, who, n.id),
              setText: (e) => this.setNote(n.id, { text: e.target.value }),
            };
          });
        return {
          id: who,
          name,
          color,
          isYou: s.me === who,
          canWrite: s.me === who && can("team"),
          youTag: s.me === who ? "(you)" : "",
          count: tasks.filter((t) => !t.isDone).length,
          tasks,
          notes,
          noteHint:
            s.me === who && !can("team")
              ? ""
              : s.me === who
                ? "Click your board to write a note"
                : (notes.length ? notes.length + (notes.length === 1 ? " note · " : " notes · ") : "") +
                  "🔒 only " +
                  name +
                  " can use this",
          pressBoard: (e) => this.pressBoard(e),
          clickBoard: (e) => this.clickBoard(e, who),
          boardCls:
            (s.me === who ? "board boardMine" : "board") + (notes.some((n) => n.isActive) ? " boardWriting" : ""),
          writeNote: () => this.startNote(),
          sayHowToToss: () => this.say("Drag a note here, or press the note and then Throw away."),
          bringBack: s.me === who && s.thrownNote?.board === who ? () => this.bringBackNote() : null,
          dropHint: !can("team")
            ? ""
            : s.me === who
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
