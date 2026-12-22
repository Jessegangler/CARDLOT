// Bookkeeping's part of the app view model: only navigation. The screens load their own data from the API.

export const bookkeepingMethods = {
  booksVals(s) {
    return {
      isBooks: s.screen === "bookkeeping",
      bkTab: s.bk.tab,
      bkFocus: s.bk.focus,
      /** Opens a bookkeeping screen, optionally on one payout or bank account. */
      bkGo: (tab, focus) => this.setState({ bk: { tab, focus } }),
      /** The same from another area of the app. */
      openBooks: (tab, focus = null) => this.setState({ screen: "bookkeeping", bk: { tab, focus } }),
    };
  },
};
