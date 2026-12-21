// Sabo state: tabs, deal alert rules per partner (mock).
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function saboInitialState(_logic) {
  return {
    // The made-up card details screen (mockCards.js).
    sel: null,
    editing: false,
    sportPick: false,
    sportOv: {},
    ebay: null,
    ebayF: {},
    listedOv: {},
    sabo: {
      tab: "home",
      dl: {},
      nudged: false,
      buy: 0,
      ask: "",
      bought: [],
      drafted: false,
      shipped: {},
      watch: {},
      skip: {},
      rulesOpen: false,
      rules: {
        Lucas: {
          on: true,
          min: "100",
          max: "200",
          stages: [
            { m: 30, via: "app" },
            { m: 15, via: "push" },
            { m: 5, via: "push" },
          ],
          devices: ["Lucas iPhone (Home Screen app)"],
          qFrom: "22:00",
          qTo: "07:00",
        },
        Jesse: {
          on: true,
          min: "50",
          max: "500",
          stages: [{ m: 30, via: "app" }],
          devices: [],
          qFrom: "22:00",
          qTo: "07:00",
        },
        Jaren: {
          on: false,
          min: "",
          max: "",
          stages: [{ m: 30, via: "app" }],
          devices: [],
          qFrom: "22:00",
          qTo: "07:00",
        },
      },
    },
  };
}
