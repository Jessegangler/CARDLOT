// View model for calendar: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

import { can } from "../../lib/whoIsIn";
import {
  dateOfKey,
  dropEvent,
  loadCalendarShows,
  loadEvents,
  loadPaperDates,
  saveEvent as storeEvent,
  showOfEvent,
} from "./calendarApi";
import { BLANK_FORM, dayKey as key, formProblem, happensOn, timeText } from "./events";

export const calendarMethods = {
  /** The events, and the card shows and streams that belong with them (#150). */
  loadCalendar() {
    loadEvents().then(
      (events) => this.setState({ events }),
      () => undefined, // the calendar stays as it is; Calendar shows nothing rather than an old copy
    );
    this.loadCalendarShows();
    this.loadPaperDates();
  },
  /** Read again after each change in Documents. */
  loadPaperDates() {
    loadPaperDates().then(
      (paperDates) => this.setState({ paperDates }),
      () => undefined, // as for the events; Operations says when it can't read them
    );
  },
  loadCalendarShows() {
    loadCalendarShows().then(
      (calShows) => this.setState({ calShows }),
      () => undefined, // the events still show, without their show's button
    );
  },
  /** Calendar: month / week / quarter / year views, event form, upcoming list. */
  calendarVals() {
    const s = this.state;
    const typ = {
      show: ["Card show", "#1f4fd1", "#fff"],
      stream: ["Whatnot stream", "#d7263d", "#fff"],
      dead: ["Deadline", "#0a1f44", "#fff"],
      tax: ["Tax / filing", "#0e7c86", "#fff"],
      renew: ["Renewal", "#f5b301", "#1b1f2a"],
      meet: ["Meeting", "#1f9d55", "#fff"],
    };
    const MN = [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ];
    const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const c = s.cal;
    const repText = (r) =>
      r.rep === "none"
        ? "One time"
        : r.rep === "weekly"
          ? "Every " + r.days.map((x) => DOW[x]).join(", ")
          : r.rep === "biweekly"
            ? "Every 2 weeks"
            : r.rep.charAt(0).toUpperCase() + r.rep.slice(1);
    const shows = s.calShows ?? [];
    const openInEvents = (tab, showId) => {
      this.setState({ screen: "events", eventsPage: { tab, showId } });
      window.scrollTo?.(0, 0);
    };
    /** What CalendarShow.tsx needs to start, open or sum up the card show or stream on that day. */
    const showPart = (type, day, show, eventId) =>
      (type !== "show" && type !== "stream") || (!show && !eventId)
        ? {}
        : {
            show: {
              type,
              day: dateOfKey(day),
              id: show?.id ?? null,
              state: show?.state ?? "planned",
              open: async () => {
                if (type === "stream") openInEvents("whatnot", null);
                else openInEvents("shows", show?.id ?? (await showOfEvent(eventId, dateOfKey(day))));
              },
            },
          };
    const evOn = (y, m, d) =>
      s.events
        .concat(s.paperDates)
        .filter((r) => !s.hidden[r.type] && happensOn(r, key(y, m, d)))
        .map((r) => ({
          ...showPart(
            r.type,
            key(y, m, d),
            shows.find((x) => x.calendar_event_id === r.id && x.day === dateOfKey(key(y, m, d))),
            r.id,
          ),
          canEdit: !r.from && can("team"),
          title: r.title,
          short: r.title.length > 22 ? r.title.slice(0, 21) + "…" : r.title,
          time: timeText(r),
          location: r.location.trim(),
          notes: r.notes || "",
          hasShort: !!r.notes && r.notes.length <= 34,
          hasLong: !!r.notes && r.notes.length > 34,
          openDay: (e) => {
            e.stopPropagation();
            this.setState({ cal: Object.assign({}, c, { y, m, d }), open: key(y, m, d) });
          },
          type: typ[r.type][0],
          bg: typ[r.type][1],
          fg: typ[r.type][2],
          repeatText: r.from ? "From " + r.from : repText(r),
          delLabel: r.rep === "none" ? "Delete" : "Delete series",
          del: () => {
            this.setState({
              events: s.events.filter((x) => x !== r),
              ...(s.editing === r ? { editing: null, adding: false, form: BLANK_FORM } : {}),
            });
            if (r.id)
              dropEvent(r.id).then(
                () => this.loadCalendarShows(), // a show that was only planned went with it
                (error) => {
                  this.setState({ events: this.state.events.concat([r]) });
                  this.say(error instanceof Error ? error.message : "The event could not be deleted.");
                },
              );
          },
          // A series opens on its first day, so a change is for the whole series.
          edit: () => {
            clearTimeout(this._grow);
            const [y, m, d] = [Math.floor(r.start / 10000), (Math.floor(r.start / 100) % 100) - 1, r.start % 100];
            const view = c.view === "week" ? "week" : "month";
            this.setState({
              cal: { ...c, view, y, m, d },
              open: null,
              adding: true,
              editing: r,
              form: r,
              formTried: false,
            });
          },
        }))
        .concat(
          // Made in Events, so there is no calendar event to change: they open there.
          shows
            .filter((x) => !x.calendar_event_id && !s.hidden[x.type] && x.day === dateOfKey(key(y, m, d)))
            .map((x) => ({
              ...showPart(x.type, key(y, m, d), x),
              title: x.name,
              short: x.name.length > 22 ? x.name.slice(0, 21) + "…" : x.name,
              time: "All day",
              location: x.place,
              notes: "",
              type: typ[x.type][0],
              bg: typ[x.type][1],
              fg: typ[x.type][2],
              repeatText: "One time",
              canEdit: false,
            })),
        );
    const setCal = (o) => this.setState({ cal: Object.assign({}, c, o) });
    const isSel = (y, m, d) => y === c.y && m === c.m && d === c.d;
    const now = new Date();
    const isToday = (y, m, d) => key(y, m, d) === key(now.getFullYear(), now.getMonth(), now.getDate());
    const dayStyle = (y, m, d, big) => {
      const sel = isSel(y, m, d);
      return (
        "min-height: " +
        (big ? 220 : 116) +
        "px; text-align: left; border: 2px solid " +
        (isToday(y, m, d) ? "#d7263d" : sel ? "#1f4fd1" : "var(--line)") +
        "; background: " +
        (sel ? "var(--sel)" : "var(--card)") +
        "; border-radius: 10px; padding: 8px; font: 400 24px 'Bebas Neue', Impact, sans-serif; color: var(--text); cursor: pointer; display: flex; flex-direction: column; gap: 4px; align-items: stretch; position: relative; transition: transform .15s ease-out, box-shadow .15s ease-out;" +
        (s.open === key(y, m, d)
          ? " z-index: 25;"
          : sel
            ? " transform: scale(1.1); z-index: 2; box-shadow: 0 12px 28px rgba(10,31,68,.28);"
            : " box-shadow: var(--raised-small);")
      );
    };
    const startAdd = (y, m, d) => (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      if (!can("team")) return;
      clearTimeout(this._grow);
      this.setState({
        cal: Object.assign({}, c, { y, m, d, view: c.view === "week" ? "week" : "month" }),
        open: c.view === "week" ? null : key(y, m, d),
        adding: false,
        flash: s.flash + 1,
        ...(s.editing ? { editing: null, form: BLANK_FORM } : {}),
        formTried: false,
      });
      this._grow = setTimeout(() => this.setState({ adding: true }), 450);
    };
    const flash = startAdd;
    const stop = (e) => e.stopPropagation();
    const closeDayPanel = () => {
      clearTimeout(this._grow);
      this.setState({ open: null, adding: false, ...(s.editing ? { editing: null, form: BLANK_FORM } : {}) });
    };
    const closeDay = (e) => {
      e.stopPropagation();
      closeDayPanel();
    };
    const first = new Date(c.y, c.m, 1).getDay(),
      len = new Date(c.y, c.m + 1, 0).getDate();
    const cells = [];
    for (let k = 0; k < first; k++)
      cells.push({
        n: "",
        ev: [],
        style: "min-height: 116px; border: 0; background: var(--soft); border-radius: 10px",
        pick: () => {},
        dbl: () => {},
        aria: "empty",
        showAdd: false,
        isOpen: false,
        noEv: false,
        popStyle: "",
        popTitle: "",
        add: () => {},
        close: () => {},
        addCls: "btn",
      });
    const nRows = Math.ceil((first + len) / 7);
    const shineCls = s.flash ? (s.flash % 2 ? "shineA" : "shineB") : "";
    for (let d = 1; d <= len; d++) {
      const i = first + d - 1,
        col = i % 7,
        row = Math.floor(i / 7),
        lowRow = row >= nRows - 2 && row > 1,
        leftA = col <= 3;
      cells.push({
        n: String(d),
        ev: evOn(c.y, c.m, d),
        style: dayStyle(c.y, c.m, d, false),
        pick: () => {
          clearTimeout(this._grow);
          this.setState({ cal: Object.assign({}, c, { d }), open: null, adding: false });
        },
        dbl: flash(c.y, c.m, d),
        aria: MN[c.m] + " " + d,
        showAdd: false,
        isOpen: s.open === key(c.y, c.m, d),
        noEv: evOn(c.y, c.m, d).length === 0,
        popTitle: DOW[col] + " · " + MN[c.m].slice(0, 3) + " " + d,
        add: startAdd(c.y, c.m, d),
        close: closeDay,
        addCls: "btn " + shineCls,
        popStyle:
          "position: absolute; z-index: 30; " +
          (lowRow ? "bottom: -6px;" : "top: -6px;") +
          (leftA ? " left: -6px;" : " right: -6px;") +
          " width: calc(200% + 20px); min-height: calc(200% + 20px); box-sizing: border-box; background: linear-gradient(var(--card), var(--card)) var(--page); border: 3px solid #1f4fd1; border-radius: 14px; box-shadow: 0 22px 50px rgba(10,31,68,.35); padding: 12px 14px; cursor: default; transform-origin: " +
          (lowRow ? "bottom " : "top ") +
          (leftA ? "left" : "right") +
          "; font-family: Inter, sans-serif; text-align: left; display: flex; flex-direction: column; gap: 8px",
      });
    }
    const selDate = new Date(c.y, c.m, c.d),
      ws = new Date(c.y, c.m, c.d - selDate.getDay());
    const week = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const t = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i);
      const y = t.getFullYear(),
        m = t.getMonth(),
        d = t.getDate();
      return {
        dow: DOW[i],
        n: (m !== c.m ? MN[m].slice(0, 3) + " " : "") + d,
        ev: evOn(y, m, d),
        style: dayStyle(y, m, d, true),
        pick: () => setCal({ y, m, d }),
        dbl: flash(y, m, d),
      };
    });
    const mini = (y, m) => {
      const f = new Date(y, m, 1).getDay(),
        l = new Date(y, m + 1, 0).getDate();
      const days = [];
      let count = 0;
      const types = {};
      for (let k = 0; k < f; k++) days.push({ n: "", bg: "transparent", fg: "#0a1f44", w: 400 });
      for (let d = 1; d <= l; d++) {
        const e = evOn(y, m, d);
        count += e.length;
        e.forEach((x) => {
          types[x.type] = (types[x.type] || 0) + 1;
        });
        days.push({
          n: String(d),
          bg: e.length ? e[0].bg : isToday(y, m, d) ? "#ffe1e5" : "transparent",
          fg: e.length ? e[0].fg : isToday(y, m, d) ? "#0a1f44" : "var(--ink)",
          w: e.length ? 800 : 400,
        });
      }
      const summary = Object.keys(types).length
        ? Object.keys(types)
            .map((t) => types[t] + " " + t.toLowerCase() + (types[t] > 1 ? "s" : ""))
            .join(" · ")
        : "Nothing planned yet";
      return {
        name: MN[m],
        count,
        countBg: count ? "#d7263d" : "#5b6478",
        days,
        summary,
        open: () => this.setState({ cal: Object.assign({}, c, { view: "month", y, m, d: 1 }) }),
      };
    };
    const qStart = Math.floor(c.m / 3) * 3;
    const minis =
      c.view === "year"
        ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => mini(c.y, m))
        : [0, 1, 2].map((i) => mini(c.y, qStart + i));
    const range = c.view === "year" ? [[0, 11]] : c.view === "quarter" ? [[qStart, qStart + 2]] : [[c.m, c.m]];
    const counts = {};
    let total = 0;
    if (c.view === "week") {
      week.forEach((w) =>
        w.ev.forEach((e) => {
          counts[e.type] = (counts[e.type] || 0) + 1;
          total++;
        }),
      );
    } else {
      for (let m = range[0][0]; m <= range[0][1]; m++) {
        const l = new Date(c.y, m + 1, 0).getDate();
        for (let d = 1; d <= l; d++)
          evOn(c.y, m, d).forEach((e) => {
            counts[e.type] = (counts[e.type] || 0) + 1;
            total++;
          });
      }
    }
    const stats = Object.keys(typ)
      .filter((t) => counts[typ[t][0]])
      .map((t) => ({
        n: counts[typ[t][0]],
        label: (typ[t][0] + (counts[typ[t][0]] > 1 ? "s" : "")).toUpperCase(),
        color: typ[t][1] === "#f5b301" ? "#b07d00" : t === "dead" ? "var(--ink)" : typ[t][1],
      }));
    const views = [
      ["week", "Week"],
      ["month", "Month"],
      ["quarter", "Quarter"],
      ["year", "Year"],
    ];
    const viewBtns = views.map(([k, l]) => ({
      label: l,
      cls: c.view === k ? "btn" : "btn2",
      go: () => setCal({ view: k }),
    }));
    const step = (dir) => () => {
      if (c.view === "year") setCal({ y: c.y + dir });
      else if (c.view === "quarter") {
        const t = new Date(c.y, c.m + 3 * dir, 1);
        setCal({ y: t.getFullYear(), m: t.getMonth(), d: 1 });
      } else if (c.view === "week") {
        const t = new Date(c.y, c.m, c.d + 7 * dir);
        setCal({ y: t.getFullYear(), m: t.getMonth(), d: t.getDate() });
      } else {
        const t = new Date(c.y, c.m + dir, 1);
        setCal({ y: t.getFullYear(), m: t.getMonth(), d: 1 });
      }
    };
    const calTitle =
      c.view === "year"
        ? "Full year"
        : c.view === "quarter"
          ? "Q" + (qStart / 3 + 1) + " · " + MN[qStart].slice(0, 3) + "-" + MN[qStart + 2].slice(0, 3)
          : c.view === "week"
            ? "Week of " + MN[ws.getMonth()].slice(0, 3) + " " + ws.getDate()
            : MN[c.m];
    const statPeriod =
      c.view === "year"
        ? "THIS YEAR"
        : c.view === "quarter"
          ? "THIS QUARTER"
          : c.view === "week"
            ? "THIS WEEK"
            : "THIS MONTH";
    const filters = Object.keys(typ).map((t) => {
      const on = !s.hidden[t];
      return {
        label: typ[t][0],
        on: on ? "true" : "false",
        bg: typ[t][1],
        chipBg: on ? typ[t][1] : "#fff",
        chipFg: on ? typ[t][2] : "#5b6478",
        toggle: () => this.setState({ hidden: Object.assign({}, s.hidden, { [t]: on }) }),
      };
    });
    const selEvents = evOn(c.y, c.m, c.d);
    const upcoming = [];
    for (let i = 0; i < 14 && upcoming.length < 7; i++) {
      const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const y = t.getFullYear(),
        m = t.getMonth(),
        d = t.getDate();
      evOn(y, m, d).forEach((e) =>
        upcoming.push(
          Object.assign({}, e, {
            dayLabel: i === 0 ? "Today" : i === 1 ? "Tomorrow" : DOW[t.getDay()] + " " + MN[m].slice(0, 3) + " " + d,
            open: () =>
              this.setState({ screen: "calendar", cal: Object.assign({}, c, { view: "month", y, m, d }), dbl: null }),
          }),
        ),
      );
    }
    const f = s.form;
    const problem = formProblem(f, key(c.y, c.m, c.d));
    const setF = (o) => this.setState({ form: Object.assign({}, f, o) });
    const dayBtns = ["S", "M", "T", "W", "T", "F", "S"].map((l, i) => {
      const on = f.days.indexOf(i) >= 0;
      return {
        l,
        on: on ? "true" : "false",
        bg: on ? "#1f4fd1" : "var(--card)",
        fg: on ? "#fff" : "var(--accent)",
        toggle: () => setF({ days: on ? f.days.filter((x) => x !== i) : f.days.concat([i]) }),
      };
    });
    const calVals = {
      cells,
      week,
      minis,
      viewBtns,
      stats,
      filters,
      statTotal: total,
      statPeriod,
      calTitle,
      calYear: String(c.y),
      vMonth: c.view === "month",
      vWeek: c.view === "week",
      vMinis: c.view === "year" || c.view === "quarter",
      miniMin: c.view === "year" ? "220px" : "300px",
      miniFont: c.view === "year" ? "11px" : "14px",
      calPrev: step(-1),
      calNext: step(1),
      selEvents,
      noEvents: selEvents.length === 0,
      selDayLabel: DOW[selDate.getDay()] + ", " + MN[c.m] + " " + c.d,
      formDateText: c.m + 1 + "/" + c.d + "/" + c.y,
      upcoming,
      shineCls,
      stop,
      startAddSel: startAdd(c.y, c.m, c.d),
      cancelAdd: (e) => {
        clearTimeout(this._grow);
        this.setState({ adding: false, ...(s.editing ? { editing: null, form: BLANK_FORM } : {}) });
      },
      dayPanelOpen: !!s.open || !!s.adding,
      closeDayPanel,
      showForm: !!s.adding && (c.view === "month" || c.view === "week"),
      formStyle: (() => {
        const col = c.view === "week" ? selDate.getDay() : (first + c.d - 1) % 7,
          side = col <= 2 ? "right" : "left";
        return (
          "position: absolute; top: 0; bottom: 0; " +
          side +
          ": 0; z-index: 40; width: calc((100% - 48px) * 3 / 7 + 16px); min-width: 360px; background: linear-gradient(var(--card), var(--card)) var(--page); border-radius: 14px; box-shadow: 0 24px 60px rgba(10,31,68,.45), 0 0 0 2px #1f4fd1; overflow-y: auto; transform-origin: " +
          (side === "right" ? "left" : "right") +
          " 30%"
        );
      })(),
      formDateLong: DOW[selDate.getDay()] + ", " + MN[c.m] + " " + c.d,
      typeChips: Object.keys(typ).map((k) => ({
        label: typ[k][0],
        on: f.type === k ? "true" : "false",
        style:
          "border: 2px solid " +
          typ[k][1] +
          "; background: " +
          (f.type === k ? typ[k][1] : "#fff") +
          "; color: " +
          (f.type === k ? typ[k][2] : "#1b1f2a"),
        pick: () => setF({ type: k }),
      })),
      repChips: [
        ["none", "Never"],
        ["weekly", "Weekly"],
        ["biweekly", "Every 2 weeks"],
        ["monthly", "Monthly"],
        ["quarterly", "Quarterly"],
        ["yearly", "Yearly"],
      ].map(([k, l]) => ({
        label: l,
        on: f.rep === k ? "true" : "false",
        style:
          "border: 2px solid var(--ink); background: " +
          (f.rep === k ? "var(--ink)" : "var(--card)") +
          "; color: " +
          (f.rep === k ? "var(--page)" : "var(--ink)"),
        pick: () => setF({ rep: k, days: f.days.length ? f.days : [selDate.getDay()] }),
      })),
      showDays: f.rep === "weekly" || f.rep === "biweekly",
      showEnds: f.rep !== "none",
      dayBtns,
      f,
      setF,
      isEditing: !!s.editing,
      formDay: [c.y, String(c.m + 1).padStart(2, "0"), String(c.d).padStart(2, "0")].join("-"),
      setFormDay: (e) => {
        const [y, m, d] = e.target.value.split("-").map(Number);
        if (y >= 2000 && m && d) setCal({ y, m: m - 1, d });
      },
      formProblem: s.formTried ? problem : "",
      saveEvent: () => {
        if (problem) {
          this.setState({ formTried: true });
          return;
        }
        const event = {
          ...f,
          id: s.editing ? s.editing.id : undefined,
          title: f.title.trim(),
          days: f.days.length ? f.days : [selDate.getDay()],
          start: key(c.y, c.m, c.d),
        };
        const before = s.editing;
        storeEvent(event).then(
          (saved) => {
            this.setState({ events: this.state.events.map((x) => (x === event ? saved : x)) });
            this.loadCalendar(); // a show that was only planned moved along
          },
          (error) => {
            this.setState({
              events: before
                ? this.state.events.map((x) => (x === event ? before : x))
                : this.state.events.filter((x) => x !== event),
            });
            this.say(error instanceof Error ? error.message : "The event could not be saved.");
          },
        );
        this.setState({
          events: s.editing ? s.events.map((x) => (x === s.editing ? event : x)) : s.events.concat([event]),
          editing: null,
          form: BLANK_FORM,
          formTried: false,
          adding: false,
          open: c.view === "month" ? key(c.y, c.m, c.d) : null,
        });
      },
    };
    this._refreshCalendar ??= () => this.loadCalendar();
    return {
      refreshCalendar: this._refreshCalendar,
      isCal: s.screen === "calendar",
      goCal: (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        this.setState({ screen: "calendar", menu: false });
      },
      ...calVals,
    };
  },
};
