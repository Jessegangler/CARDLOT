// View model for operations: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

import { inMenu } from "../../lib/access";

export const operationsMethods = {
  /* OPERATIONS HUB (screen 'ops'): mileage log, documents and the business history. */
  opsVals(s) {
    const o = s.ops,
      setO = (x) => this.setState({ ops: Object.assign({}, this.state.ops, x) });
    return {
      isOps: s.screen === "ops",
      opsDocs: o.tab === "docs",
      opsMiles: o.tab === "miles",
      opsHistory: o.tab === "history",
      opsTrack: o.tab === "track",
      opsWorkers: o.tab === "workers",
      openSaboWatches: () =>
        this.setState({ screen: "sabo", sabo: Object.assign({}, this.state.sabo, { tab: "watches" }) }),
      opsTab: o.tab,
      opsTabs: [
        ["miles", "Mileage log"],
        ["docs", "Documents"],
        ["workers", "Workers"],
        ["history", "History"],
        ["track", "What we track"],
      ]
        .filter(([k]) => inMenu("ops", k))
        .map(([k, l]) => ({
          l,
          isOpen: o.tab === k,
          cls: o.tab === k ? "acctTab acctTabOn" : "acctTab",
          go: () => setO({ tab: k }),
        })),
      showExpense: o.expenseOpen,
      expenseStart: o.expenseStart,
      expensesSaved: o.expensesSaved,
      openExpense: () => setO({ expenseOpen: true, expenseStart: null }),
      /** @param {import("./expense/expenseLogic").ExpenseStart} start */
      openExpenseFor: (start) => setO({ expenseOpen: true, expenseStart: start }),
      closeExpense: () => setO({ expenseOpen: false }),
      saveExpense: (total, receiptProblem = null) => {
        setO({ expenseOpen: false, expensesSaved: o.expensesSaved + 1 });
        const receipt = receiptProblem ? ` The receipt did not save: ${receiptProblem}` : "";
        this.say(`Expense saved as a draft: ${total}. The approver posts it.${receipt}`);
      },
      showPartnerMoney: o.partnerMoneyOpen,
      openPartnerMoney: () => setO({ partnerMoneyOpen: true }),
      closePartnerMoney: () => setO({ partnerMoneyOpen: false }),
      savePartnerMoney: (what, partner, amount, posted, note = "") => {
        setO({ partnerMoneyOpen: false });
        this.say(
          `${what}: ${partner}, ${amount}. ${posted ? "Posted." : "Saved as a draft for the approver."} ${note}`.trim(),
        );
      },
      loadPaperDates: () => this.loadPaperDates(),
      sayMileage: (message) => this.say(message),
    };
  },
};
