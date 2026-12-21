// Bookkeeping hub state (which tab, review picks, import progress). Mock until the real API is wired in.
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function bookkeepingInitialState(_logic) {
  return {
    bk: {
      tab: "home",
      cur: "p1",
      sbOk: {},
      done: {},
      fix: {},
      up: 0,
      read: 0,
      refused: "",
      lines: {},
      what: null,
      ev: null,
      det: 0,
      memo: "",
      rule: true,
      rules: [],
      appr: [],
      jq: "",
      atAcc: "1290",
      xi: { jr: 0, at: 0, coa: 0, tb: 0, map: {} },
      xiDone: false,
      menu: null,
      feedOn: false,
      feedStep: 0,
      coa: {
        q: "",
        grp: "All",
        sel: null,
        add: false,
        chk: {},
        nf: { code: "", name: "", type: "Expense" },
        ov: {},
        extra: [],
      },
      rep: "pl",
      per: "year",
      cmp: false,
      drill: null,
      ye: false,
      yeOpen: null,
    },
  };
}
