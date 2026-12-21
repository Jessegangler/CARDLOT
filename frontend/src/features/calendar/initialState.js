// Calendar state and its mock events. Replace events with GET /events?month= (see docs/backend-notes.md).
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function calendarInitialState(_logic) {
  return {
    cal: { view: "month", y: 2026, m: 11, d: 20 },
    hidden: {},
    flash: 0,
    dbl: null,
    open: null,
    adding: false,
    form: { title: "", type: "meet", time: "", end: "", rep: "none", days: [], notes: "" },
    events: [
      {
        title: "Whatnot stream",
        type: "stream",
        time: "7:00 PM",
        rep: "weekly",
        days: [4],
        start: 20261201,
        notes:
          "Jaren hosts. Start with 40 bundle-box breaks, then singles from the Listed 30+ days view. Lucas packs and ships the next morning.",
      },
      {
        title: "Card show, Saginaw",
        type: "show",
        time: "5:00 PM",
        rep: "none",
        days: [],
        start: 20261221,
        notes: "Table 14. Bring the $5 box.",
      },
      { title: "Card show, Bay City", type: "show", time: "9:00 AM", rep: "none", days: [], start: 20261205 },
      { title: "DBA licence renewal", type: "renew", time: "", rep: "yearly", days: [], start: 20261228 },
      { title: "Year-end card count", type: "dead", time: "", rep: "yearly", days: [], start: 20261231 },
      {
        title: "Partners meeting",
        type: "meet",
        time: "6:30 PM",
        rep: "monthly",
        days: [],
        start: 20261210,
        notes:
          "Agenda: lot tracker review (Schultz lot still not paid back), plan January shows, decide which 90+ day cards go to the $5 box.",
      },
      {
        title: "Sales tax filing (date to confirm)",
        type: "tax",
        time: "",
        rep: "quarterly",
        days: [],
        start: 20270120,
      },
      { title: "Card show, Lansing", type: "show", time: "10:00 AM", rep: "none", days: [], start: 20270117 },
      { title: "Taxes to Schultz Tax", type: "tax", time: "", rep: "none", days: [], start: 20270215 },
    ],
  };
}
