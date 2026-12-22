// View model for home: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

import { addDays, todayLocal } from "../performance/dateRange";
import { addNote, addTodo, changeNote, changeTodo, deleteNote, loadBoard, noteOf, taskOf } from "./todosApi";

/** Says what went wrong saving to the server; the board is loaded again so it shows what was really kept. */
function failed(logic, what) {
  return (error) => {
    logic.say((error instanceof Error ? error.message : "Something went wrong.") + " " + what);
    logic.loadHomeBoard();
  };
}

/** A note or to-do already on the server has a number; one being made on the screen has a text id. */
const saved = (id) => typeof id === "number";

export const homeMethods = {
  /** Every partner's to-dos and sticky notes, from the server (#149). */
  loadHomeBoard() {
    return loadBoard().then(
      (board) => this.setState({ tasks: board.tasks, notes: board.notes }),
      (error) => this.say(error instanceof Error ? error.message : "The to-do lists could not be loaded."),
    );
  },

  /** Opens a page from a link (see operations/history/historyLinks.ts): a screen, and its tab or card. */
  goToLink(link) {
    const s = this.state;
    const o = { screen: link.screen, menu: false, bell: false, cardSerial: link.card || "" };
    if (link.tab) o.tab = link.tab;
    if (link.books) o.bk = link.books;
    if (link.ops) o.ops = Object.assign({}, s.ops, { tab: link.ops });
    if (link.screen === "sabo" && link.tab) o.sabo = Object.assign({}, s.sabo, { tab: link.tab });
    if (link.screen === "events") o.eventsPage = link.events ?? { tab: "all" };
    if (link.screen === "performance") o.perfPage = "overview";
    this.setState(o);
    window.scrollTo?.(0, 0);
  },

  drag(e, kind, owner, id) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target && e.target.tagName === "TEXTAREA") return;
    e.preventDefault();
    const src = e.currentTarget,
      board = src.closest(".board");
    if (!board) return;
    const r = board.getBoundingClientRect(),
      k = r.width / (board.offsetWidth || r.width) || 1;
    let el = src;
    if (kind === "pad") {
      el = document.createElement("div");
      el.className = "sticky lift";
      el.style.width = "110px";
      el.style.height = "84px";
      el.style.left = board.offsetWidth - 130 + "px";
      el.style.top = board.offsetHeight - 100 + "px";
      board.appendChild(el);
    }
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
    const overTrash = (ev) => {
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      return !!(under && under.closest("[data-trash]"));
    };
    const mv = (ev) => {
      const dx = (ev.clientX - sx) / k,
        dy = (ev.clientY - sy) / k;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      el.style.left = x0 + dx + "px";
      el.style.top = y0 + dy + "px";
      if (trashCan && kind === "note") trashCan.classList.toggle("open", overTrash(ev));
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      el.classList.remove("lift");
      el.style.pointerEvents = "";
      board.style.overflow = "";
      if (card) card.style.overflow = "";
      if (trashCan) trashCan.classList.remove("open");
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const todo = under && under.closest("[data-todo]"),
        tb = under && under.closest("[data-board]");
      const nx = Math.max(0, Math.min(board.offsetWidth - 150, x0 + (ev.clientX - sx) / k)),
        ny = Math.max(0, Math.min(board.offsetHeight - 70, y0 + (ev.clientY - sy) / k));
      const s = this.state;
      if (kind === "pad") {
        el.remove();
        if (moved && tb !== board) return;
        const nid = "n" + Date.now();
        this.setState({
          notes: s.notes.concat([
            {
              id: nid,
              to: owner,
              from: s.me,
              text: "",
              x: moved ? nx : 30 + Math.random() * 40,
              y: moved ? ny : 24 + Math.random() * 40,
              rot: Math.round(Math.random() * 6 - 3),
              editing: true,
              fresh: true,
            },
          ]),
        });
        return;
      }
      if (!moved) return;
      const note = s.notes.find((n) => n.id === id);
      if (under && under.closest("[data-trash]")) {
        // The metal trash can: a note is thrown away when it's done. Only the person it's for, or who wrote it.
        if (s.me !== note.to && s.me !== note.from) {
          el.style.left = x0 + "px";
          el.style.top = y0 + "px";
          this.say("Only " + note.to + " or " + note.from + " can throw this note away.");
          return;
        }
        this.setState({ notes: s.notes.filter((n) => n.id !== id), trashBump: (s.trashBump || 0) + 1 });
        this.say("Thrown away. Done!");
        if (saved(id)) deleteNote(id).catch(failed(this, "The note was not thrown away."));
        return;
      }
      if (todo && todo.getAttribute("data-todo") === owner) {
        if (s.me !== owner) {
          el.style.left = x0 + "px";
          el.style.top = y0 + "px";
          this.say("Only " + owner + " can move " + owner + "'s sticky notes into the to-do list.");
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
        this.say("Moved to " + owner + "'s to-do. Everyone can see it's being worked on.");
        return;
      }
      if (todo) {
        el.style.left = x0 + "px";
        el.style.top = y0 + "px";
        this.say("Notes can only go into the to-do list of the person they're for.");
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
      el.style.left = x0 + "px";
      el.style.top = y0 + "px";
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
  },

  /** Home: partner switcher, each partner's to-do list and sticky notes, highlights. */
  homeVals() {
    const s = this.state;
    return {
      goTo: (link) => this.goToLink(link),
      cardSerial: s.cardSerial || "",
      closeCardSerial: () => this.setState({ cardSerial: "" }),
      trashBump: s.trashBump || 0,
      meBtns: ["Jesse", "Lucas", "Jaren"].map((n) => ({
        name: n,
        on: s.me === n ? "true" : "false",
        go: () => this.setState({ me: n }),
        style:
          "border: 2px solid var(--ink); border-radius: 999px; padding: 4px 12px; font: 700 12px Inter; cursor: pointer; min-height: 32px; background: " +
          (s.me === n ? "var(--ink)" : "var(--card)") +
          "; color: " +
          (s.me === n ? "var(--page)" : "var(--ink)"),
      })),
      members: ["Jesse", "Lucas", "Jaren"].map((who, wi) => {
        const today = todayLocal(),
          MS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const setTask = (tid, o) => {
          const tasks = Object.assign({}, s.tasks);
          tasks[who] = tasks[who].map((t) => (t.id === tid ? Object.assign({}, t, o) : t));
          this.setState({ tasks });
        };
        const tasks = s.tasks[who].map((t) => {
          const od = t.due && t.due < today && !t.isDone,
            td = t.due === today;
          const dd = t.due ? MS[+t.due.slice(5, 7) - 1] + " " + +t.due.slice(8, 10) : "";
          return {
            text: t.text,
            from: t.from || "",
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
            formTitle: t.fromNote ? "New from " + t.from + "'s sticky note" : "Edit task",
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
                this.say("Only " + who + " can cross off " + who + "'s tasks.");
                return;
              }
              setTask(t.id, { isDone: !t.isDone });
              if (saved(t.id)) changeTodo(t.id, { done: !t.isDone }).catch(failed(this, "It was not saved."));
              if (!t.isDone) this.say(who + " crossed off: " + t.text);
            },
          };
        });
        const notes = s.notes
          .filter((n) => n.to === who)
          .map((n) => {
            const L = n.text.length,
              w = n.editing ? 200 : Math.max(130, Math.min(240, 110 + L * 1.4)),
              fs = L < 50 ? 15 : L < 120 ? 13 : 11.5;
            return {
              id: n.id,
              text: n.text,
              from: n.from,
              editing: !!n.editing,
              showText: !n.editing,
              cls: n.fresh ? "dayPop" : "",
              style:
                "left: " +
                n.x +
                "px; top: " +
                n.y +
                "px; width: " +
                w +
                "px; font-size: " +
                fs +
                "px; transform: rotate(" +
                (n.rot || 0) +
                "deg); transform-origin: bottom right",
              down: (e) => this.drag(e, "note", who, n.id),
              setText: (e) =>
                this.setState({
                  notes: s.notes.map((x) => (x.id === n.id ? Object.assign({}, x, { text: e.target.value }) : x)),
                }),
              finish: (e) => {
                const v = e.target.value.trim();
                this.setState({
                  notes: v
                    ? s.notes.map((x) =>
                        x.id === n.id ? Object.assign({}, x, { text: v, editing: false, fresh: false }) : x,
                      )
                    : s.notes.filter((x) => x.id !== n.id),
                });
                if (!v && saved(n.id)) deleteNote(n.id).catch(failed(this, "The note was not thrown away."));
                if (v && saved(n.id) && v !== n.text)
                  changeNote(n.id, { text: v }).catch(failed(this, "The note was not saved."));
                if (v && !saved(n.id))
                  addNote(Object.assign({}, n, { text: v }))
                    .then((kept) =>
                      this.setState({
                        notes: this.state.notes.map((x) =>
                          x.id === n.id ? Object.assign(noteOf(kept), { fresh: false }) : x,
                        ),
                      }),
                    )
                    .catch(failed(this, "The note was not saved."));
                if (v && !saved(n.id)) {
                  this.say("Sticky note left for " + who + ".");
                  if (who !== s.me)
                    this.setState({
                      notifs: [
                        {
                          id: "x" + Date.now(),
                          for: who,
                          icon: "📝",
                          cat: "Tasks",
                          when: 0,
                          time: "Just now",
                          title: (s.meName || s.me) + " left you a sticky note",
                          body: '"' + v + '" It is on your board on Home.',
                          link: { screen: "home" },
                          linkLabel: "Open my board",
                        },
                      ].concat(this.state.notifs),
                    });
                }
              },
            };
          });
        return {
          name: who,
          color: ["#d7263d", "#1f4fd1", "#1f9d55"][wi],
          youTag: s.me === who ? "(you)" : "",
          count: tasks.filter((t) => !t.isDone).length,
          tasks,
          notes,
          noteCount: notes.length
            ? notes.length +
              (notes.length === 1 ? " note" : " notes") +
              (s.me === who ? " · drag one up into your to-do" : "")
            : "Drag the yellow pad out to leave a note",
          dropHint:
            s.me === who
              ? "Drag a sticky note up here to take it on."
              : "Only " + who + " can move notes into this list.",
          padDown: (e) => this.drag(e, "pad", who),
        };
      }),
      isHome: s.screen === "home",
      // A recap's sticky note opens Performance, Goals with that recap playing (PerformanceView.tsx).
      openRecap: (period, viewer) =>
        this.setState({ screen: "performance", perfPage: "goals", recapToOpen: { period, viewer } }),
      recapToOpen: s.recapToOpen,
      recapOpened: () => this.setState({ recapToOpen: null }),
    };
  },
};
