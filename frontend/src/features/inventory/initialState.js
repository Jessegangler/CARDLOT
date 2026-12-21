// Inventory state: the open tab, which entry screens are open, and the bulk-add form.

import { emptyBatch } from "./bulkAddLogic";

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function inventoryInitialState(_logic) {
  return {
    tab: "dash",
    bulkOpen: false,
    purchaseOpen: false,
    tradeOpen: false,
    gradingOpen: false,
    saleOpen: false,
    showModeOpen: false,
    whatnotOpen: false,
    showCashOpen: false,
    /** Goes up when cards are added or cleared outside the card table, so it loads again. */
    cardsAdded: 0,
    bulk: emptyBatch(),
  };
}
