// View model for sabo: which tab is open. The tabs load what they show themselves.
// Methods run with `this` = the AppLogic instance (state, setState, say).

export const saboMethods = {
  saboVals(s) {
    return {
      isSabo: s.screen === "sabo",
      saboTab: s.sabo.tab,
      openSaboTab: (tab) => this.setState({ sabo: { tab } }),
    };
  },
};
