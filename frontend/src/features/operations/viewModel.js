// View model for operations: turns state into the values and handlers the views render.
// Methods run with `this` = the AppLogic instance (state, setState, say).

export const operationsMethods = {
  /* OPERATIONS HUB (screen 'ops'): mileage log, documents and the business history.
     BACKEND (documents): table documents (id, folder, name, file_key, size, uploaded_by, uploaded_at, tags, expires_on).
       Files in private storage, signed download links only. Search = name + tags. Delete = soft delete, Jesse only,
       logged. Never show account, EIN or ID numbers in names or previews. */
  opsVals(s) {
    const o = s.ops,
      setO = (x) => this.setState({ ops: Object.assign({}, this.state.ops, x) });
    return {
      isOps: s.screen === "ops",
      opsDocs: o.tab === "docs",
      opsMiles: o.tab === "miles",
      opsHistory: o.tab === "history",
      opsTrack: o.tab === "track",
      openSaboWatches: () =>
        this.setState({ screen: "sabo", sabo: Object.assign({}, this.state.sabo, { tab: "watches" }) }),
      opsTabs: [
        ["miles", "Mileage log"],
        ["docs", "Documents"],
        ["history", "History"],
        ["track", "What we track"],
      ].map(([k, l]) => ({ l, cls: o.tab === k ? "acctTab acctTabOn" : "acctTab", go: () => setO({ tab: k }) })),
      showExpense: o.expenseOpen,
      openExpense: () => setO({ expenseOpen: true }),
      closeExpense: () => setO({ expenseOpen: false }),
      saveExpense: (total, receiptProblem = null) => {
        setO({ expenseOpen: false });
        const receipt = receiptProblem ? ` The receipt did not save: ${receiptProblem}` : "";
        this.say(`Expense saved as a draft: ${total}. Jesse posts it.${receipt}`);
      },
      showPartnerMoney: o.partnerMoneyOpen,
      openPartnerMoney: () => setO({ partnerMoneyOpen: true }),
      closePartnerMoney: () => setO({ partnerMoneyOpen: false }),
      savePartnerMoney: (what, partner, amount, posted, note = "") => {
        setO({ partnerMoneyOpen: false });
        this.say(
          `${what}: ${partner}, ${amount}. ${posted ? "Posted." : "Saved as a draft for Jesse."} ${note}`.trim(),
        );
      },
      sayMileage: (message) => this.say(message),
    };
  },
};
