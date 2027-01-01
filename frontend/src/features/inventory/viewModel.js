// View model for inventory: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

import { inMenu } from "../../lib/access";
import { wentWrong } from "../../lib/apiClient";
import { can } from "../../lib/whoIsIn";
import { savePictures } from "./addCards/cardScanApi";
import { batchRequest, checkBatch, emptyBatch, shareWithRows } from "./bulkAddLogic";
import { newLotFor, postPurchase } from "./purchase/purchaseApi";
import { countCards, formatCents, isLot } from "./purchase/purchaseLogic";

export const inventoryMethods = {
  /** Inventory: the side menu, which entry screens are open, and the bulk-add form. */
  inventoryVals() {
    const s = this.state;
    const set = (o) => () => this.setState(o);
    const sideDefs = [
      ["dash", "Dashboard"],
      ["db", "Inventory database"],
      ["sales", "Sales"],
      ["an", "Inventory analytics"],
      ["lots", "Lot tracker"],
      ["grading", "At grader"],
      ["consignment", "Consignment"],
      ["low", "Low-value cards"],
      ["returns", "Returns and lost cards"],
    ];
    return {
      side: sideDefs.filter(([key]) => inMenu("inventory", key)).map(([key, label]) => ({ key, label })),
      inventoryPage: s.tab,
      openInventoryPage: (tab) => this.setState({ tab, cardsSearch: null }),
      ...(() => {
        const b = s.bulk;
        const setB = (o) => this.setState({ bulk: { ...this.state.bulk, error: "", ...o } });
        const check = checkBatch(b);
        return {
          showBulk: s.bulkOpen,
          hasDraft: b.rows.length > 0,
          bulkCount: b.rows.length,
          bulkName: b.from.trim() || "New batch",
          openBulk: () => this.setState({ bulkOpen: true }),
          closeBulk: () => this.setState({ bulkOpen: false }),
          showPurchase: s.purchaseOpen,
          openPurchase: () => this.setState({ purchaseOpen: true }),
          closePurchase: () => this.setState({ purchaseOpen: false }),
          showSpreadsheet: s.spreadsheetOpen,
          openSpreadsheet: () => this.setState({ spreadsheetOpen: true }),
          closeSpreadsheet: () => this.setState({ spreadsheetOpen: false }),
          showWhatnot: s.whatnotOpen,
          openWhatnot: () => this.setState({ whatnotOpen: true }),
          closeWhatnot: () => this.setState({ whatnotOpen: false }),
          showGrading: s.gradingOpen,
          openGrading: () => this.setState({ gradingOpen: true }),
          closeGrading: () => this.setState({ gradingOpen: false }),
          saveGrading: (count, grader, total) => {
            this.setState({ gradingOpen: false, cardsAdded: this.state.cardsAdded + 1 });
            const cards = `${count} card${count === 1 ? "" : "s"}`;
            this.say(`${cards} sent to ${grader}: ${total} added to cost. Draft for the approver.`);
          },
          showSale: s.saleOpen,
          /** With the cards ticked in the table, they are filled in already (#272). */
          openSale: (cards) => this.setState({ saleOpen: true, saleCards: Array.isArray(cards) ? cards : [] }),
          saleCards: s.saleCards || [],
          closeSale: () => this.setState({ saleOpen: false, saleCards: [] }),
          saveSale: (buyer, total) => {
            this.setState({ saleOpen: false, saleCards: [], cardsAdded: this.state.cardsAdded + 1 });
            this.say(
              can("post")
                ? `Sale to ${buyer} posted: ${total}.`
                : `Sale to ${buyer} saved as a draft: ${total}. The approver posts it.`,
            );
          },
          showTrade: s.tradeOpen,
          openTrade: () => this.setState({ tradeOpen: true }),
          closeTrade: () => this.setState({ tradeOpen: false }),
          saveTrade: (outCount, inCount, posted, note) => {
            this.setState({ tradeOpen: false, cardsAdded: this.state.cardsAdded + 1 });
            this.say(
              [
                posted
                  ? `Trade posted: ${outCount} out, ${inCount} in.`
                  : `Trade saved as a draft: ${outCount} out, ${inCount} in. The approver posts it.`,
                note,
              ]
                .filter(Boolean)
                .join(" "),
            );
          },
          resellCards: s.resellCards,
          /** A listed card has changed in the table, so it loads again. */
          closeResell: () => this.setState({ resellCards: [], cardsAdded: this.state.cardsAdded + 1 }),
          /** `resellCards`: the new cards to open in Sabo's seller assistant, after "Save and resell". */
          savePurchase: (cardCount, total, warnings, lot, resellCards = []) => {
            this.setState({ purchaseOpen: false, resellCards, cardsAdded: this.state.cardsAdded + 1 });
            const cards = `${cardCount} card${cardCount === 1 ? "" : "s"}`;
            const note = warnings.length ? " " + warnings.join(" ") : "";
            this.say(
              can("post")
                ? `Purchase posted: ${cards}, ${total}${lot ? `, in the lot ${lot}` : ""}.${note}`
                : `Purchase saved as a draft: ${cards}, ${total}${lot ? `, in the lot ${lot}` : ""}. The approver posts it.${note}`,
            );
          },
          showShowCash: s.showCashOpen,
          openShowCash: () => this.setState({ showCashOpen: true }),
          closeShowCash: () => this.setState({ showCashOpen: false }),
          saveShowCash: (what, amount) => {
            this.setState({ showCashOpen: false });
            this.say(`${what} saved as a draft: ${amount}. The approver posts it.`);
          },
          sayShowCash: (message) => this.say(message),
          bDate: b.date,
          bFrom: b.from,
          bPaid: b.paid,
          bSetDate: (e) => setB({ date: e.target.value }),
          bSetFrom: (from) => setB({ from }),
          bSetPaid: (e) => setB({ paid: e.target.value }),
          bMethod: b.method,
          bSetMethod: (e) => setB({ method: e.target.value }),
          bPartnerPaid: b.method === "partner_personal",
          bPartner: b.partner,
          bSetPartner: (partner) => setB({ partner }),
          bChoice: b.personalChoice ?? "",
          bSetChoice: (e) => setB({ personalChoice: e.target.value || null }),
          bRows: b.rows,
          bShared: b.shared,
          bShare: (field, value) =>
            this.setState({ bulk: { ...shareWithRows(this.state.bulk, field, value), error: "" } }),
          bChangeRows: (update) => setB({ rows: update(this.state.bulk.rows) }),
          bShipping: b.shipping,
          bSetShipping: (e) => setB({ shipping: e.target.value }),
          bSalesTax: b.salesTax,
          bSetSalesTax: (e) => setB({ salesTax: e.target.value }),
          bChannel: b.channel,
          bSetChannel: (e) => setB({ channel: e.target.value }),
          bTotalText: formatCents(check.totalCents),
          bSum: formatCents(check.sumCents),
          bPaidText: formatCents(check.paidCents),
          bSumBg: check.matches ? "#dcfce7" : "#fdecd3",
          bSumNote: check.sumNote,
          bReqText: check.missing ? `${check.missing} card${check.missing > 1 ? "s" : ""} missing` : "All filled",
          bReqBg: check.missing ? "#fee2e2" : "#dcfce7",
          bLot: isLot(countCards(b.rows)) ? b.from.trim() : "",
          bError: b.error,
          bSaving: b.saving,
          bDiscard: () => this.setState({ bulk: emptyBatch(), bulkOpen: false }),
          bPublish: async () => {
            if (check.problem) return setB({ error: check.problem });
            this.setState({ bulk: { ...b, error: "", saving: true } });
            try {
              const lot = await newLotFor(b.from, countCards(b.rows));
              const saved = await postPurchase(batchRequest(b, lot, can("post")));
              const warnings = [...saved.warnings, ...(await savePictures(b.rows, saved.cards))];
              this.setState({ bulk: emptyBatch(), bulkOpen: false, cardsAdded: this.state.cardsAdded + 1 });
              const serials = saved.cards.map((card) => card.serial);
              const range = serials.length > 1 ? `${serials[0]} to ${serials.at(-1)}` : serials[0];
              const cards = `${serials.length} card${serials.length === 1 ? "" : "s"}`;
              // Saved by an earlier try after all? Then the cards are in the lot from that time.
              const savedLot = saved.cards[0]?.lot ?? lot;
              const inLot = savedLot ? `, in the lot ${savedLot}` : "";
              this.say(
                [`${cards} added (${range}), bought for ${formatCents(check.totalCents)}${inLot}.`, ...warnings].join(
                  " ",
                ),
              );
            } catch (problem) {
              const error = wentWrong(problem);
              this.setState({ bulk: { ...this.state.bulk, error, saving: false } });
            }
          },
        };
      })(),
      cardsAdded: s.cardsAdded,
      inventoryChanged: (message) => {
        this.setState({ cardsAdded: this.state.cardsAdded + 1 });
        this.say(message);
      },
      isInv: s.screen === "inventory",
      tDash: s.tab === "dash",
      tDb: s.tab === "db",
      tAn: s.tab === "an",
      tLots: s.tab === "lots",
      tGrading: s.tab === "grading",
      tConsignment: s.tab === "consignment",
      tLow: s.tab === "low",
      tSales: s.tab === "sales",
      tReturns: s.tab === "returns",
      goDb: set({ tab: "db", cardsSearch: null }),
      goLots: set({ tab: "lots" }),
      openInventory: (tab) => this.setState({ screen: "inventory", tab, cardsSearch: null }),
    };
  },
};
