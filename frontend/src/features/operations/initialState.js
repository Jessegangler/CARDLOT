// Operations hub state (documents vault, mileage form).
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function operationsInitialState(_logic) {
  return {
    ops: {
      tab: "miles",
      folder: "All",
      q: "",
      added: [],
      expenseOpen: false,
      partnerMoneyOpen: false,
      trips: [],
      form: {
        date: "2026-12-21",
        who: "Lucas",
        car: "",
        cat: "Card Show",
        ev: "",
        from: "Home base",
        to: "",
        miles: "",
        src: "Google Maps",
        park: "",
        tolls: "",
        purpose: "",
      },
    },
  };
}
