// Inventory state: selected card, add/bulk-add forms, mock overrides.
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function inventoryInitialState(_logic) {
  return {
    tab: "dash",
    sel: null,
    add: false,
    step: 1,
    lot: 0,
    editing: false,
    sportPick: false,
    sportOv: {},
    ebay: null,
    ebayF: {},
    listedOv: {},
    bulkOpen: false,
    purchaseOpen: false,
    tradeOpen: false,
    gradingOpen: false,
    saleOpen: false,
    showModeOpen: false,
    whatnotOpen: false,
    showCashOpen: false,
    added: [],
    bulk: {
      date: "2026-12-14",
      from: "Sag Card Show 3",
      paid: "$36.00",
      rows: [
        {
          id: "b1",
          title: "2025 Topps Chrome - Jackson Holliday #88 (RC)",
          player: "Jackson Holliday",
          price: "$6.00",
        },
        { id: "b2", title: "2024 Prizm - Caitlin Clark #22 Silver", player: "Caitlin Clark", price: "$22.00" },
        { id: "b3", title: "2023 Donruss Optic - CJ Stroud Rated Rookie", player: "", price: "$8.00" },
      ],
    },
  };
}
