// View model for home: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

export const homeMethods = {
  /** Opens a page from a link (see operations/history/historyLinks.ts): a screen, and its tab or card. */
  goToLink(link) {
    const s = this.state;
    const o = { screen: link.screen, menu: false, bell: false };
    if (link.tab) o.tab = link.tab;
    if (link.books) o.bk = link.books;
    if (link.ops) o.ops = Object.assign({}, s.ops, { tab: link.ops });
    this.setState(o);
    if (link.card && this._sbOpen) this._sbOpen(link.card);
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
        this.log("Tasks", "Threw away sticky note from " + note.from + ': "' + note.text + '"');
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
        tasks[owner] = tasks[owner].concat([
          { id: "t" + Date.now(), text: note.text, from: note.from, fromNote: true, due: "", askDue: true },
        ]);
        this.setState({ tasks, notes: s.notes.filter((n) => n.id !== id) });
        this.say("Moved to " + owner + "'s to-do. Everyone can see it's being worked on.");
        this.log("Tasks", "Moved sticky note from " + note.from + ' into to-do: "' + note.text + '"');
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
    const dollars = (cents) => (cents < 0 ? "−$" : "$") + (Math.abs(cents) / 100).toFixed(2);
    const channels = { ebay: "eBay", whatnot: "Whatnot", show: "Card show", direct: "Direct" };
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    return {
      goTo: (link) => this.goToLink(link),
      trashBump: s.trashBump || 0,
      // BACKEND (Recent sales): GET /api/sales/recent?limit=6 replaces s.recentSales (see RecentSales.tsx).
      recentSales: (s.recentSales ?? []).map((sale) => {
        const profit = sale.net - sale.cost;
        const [, month, day] = sale.date.split("-").map(Number);
        return {
          title: sale.title,
          sport: sale.sport,
          channel: channels[sale.channel] || sale.channel,
          channelKey: sale.channel,
          when: months[month - 1] + " " + day,
          price: dollars(sale.price),
          profit: (profit >= 0 ? "+" : "") + dollars(profit) + " profit",
          loss: profit < 0,
        };
      }),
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
        const TODAY = "2026-12-20",
          MS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const others = ["Jesse", "Lucas", "Jaren"].filter((x) => x !== who).join(" and ");
        const addDays = (n) => {
          const t = new Date(2026, 11, 20 + n);
          return (
            t.getFullYear() +
            "-" +
            String(t.getMonth() + 1).padStart(2, "0") +
            "-" +
            String(t.getDate()).padStart(2, "0")
          );
        };
        const setTask = (tid, o) => {
          const tasks = Object.assign({}, s.tasks);
          tasks[who] = tasks[who].map((t) => (t.id === tid ? Object.assign({}, t, o) : t));
          this.setState({ tasks });
        };
        const tasks = s.tasks[who].map((t) => {
          const od = t.due && t.due < TODAY && !t.isDone,
            td = t.due === TODAY;
          const dd = t.due ? MS[+t.due.slice(5, 7) - 1] + " " + +t.due.slice(8, 10) : "";
          return {
            text: t.text,
            from: t.from || "",
            fromNote: !!t.fromNote,
            askDue: !!t.askDue,
            hasDue: !!t.due && !t.askDue,
            dueText: od ? "Overdue since " + dd + " · " + others + " notified" : td ? "Due today" : "Due " + dd,
            dueBg: od ? "#fee2e2" : td ? "#fdecd3" : "#eef0f4",
            dueFg: od ? "#991b1b" : td ? "#8a4b00" : "#39415a",
            due: t.due || "",
            others,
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
              go: () => setTask(t.id, { due: addDays(n) }),
              style:
                "border: 2px solid #c9a227; border-radius: 999px; padding: 4px 12px; font: 700 12px Inter; cursor: pointer; min-height: 34px; background: " +
                (t.due === addDays(n) ? "#8a6d1a" : "#fff") +
                "; color: " +
                (t.due === addDays(n) ? "#fff" : "#6b5200"),
            })),
            pickDate: (e) => setTask(t.id, { due: e.target.value }),
            setText: (e) => setTask(t.id, { text: e.target.value }),
            save: () => {
              if (!t.due) {
                this.say("Pick a finish-by date first.");
                return;
              }
              this.log("Tasks", "Set due date " + t.due + " on: " + t.text);
              setTask(t.id, { askDue: false });
            },
            done: () => {
              if (s.me !== who) {
                this.say("Only " + who + " can cross off " + who + "'s tasks.");
                return;
              }
              setTask(t.id, { isDone: !t.isDone });
              if (!t.isDone) this.say(who + " crossed off: " + t.text);
              this.log("Tasks", (t.isDone ? "Un-crossed: " : "Crossed off: ") + t.text);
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
                if (v) {
                  this.say("Sticky note left for " + who + ".");
                  this.log("Tasks", "Left a sticky note for " + who + ': "' + v + '"');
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
      // BACKEND (Highlights): the ones with a source turn real when it is connected (outsideNews.ts). The others need
      // the app's own sales, lots and listings, which are not wired yet.
      highlights: [
        { text: "December sales goal hit: $1,240 of $1,000.", date: "Dec 20", up: true, down: false },
        { text: "eBay impressions down from 290,000 to 210,000 vs last month.", date: "Dec 19", up: false, down: true, source: "ebay" },
        {
          text: "Last Whatnot stream: +1,005 impressions vs the stream before.",
          date: "Dec 16",
          up: true,
          down: false,
          source: "whatnot",
        },
        { text: "Schultz lot passed 60% paid back.", date: "Dec 14", up: true, down: false },
        { text: "No new eBay listings so far this week.", date: "Dec 12", up: false, down: true },
        { text: "YouTube video passed 1,000 views.", date: "Dec 9", up: true, down: false, source: "youtube" },
      ],
      isHome: s.screen === "home",
      // A recap's sticky note opens Performance, Goals with that recap playing (PerformanceView.tsx).
      openRecap: (period, viewer) => this.setState({ screen: "performance", recapToOpen: { period, viewer } }),
      recapToOpen: s.recapToOpen,
      recapOpened: () => this.setState({ recapToOpen: null }),
    };
  },
};
