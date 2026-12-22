// View model for Events: which tab or card show is open. The pages load their own data (features/events).
// Methods run with `this` = the AppLogic instance (state, setState, say).

export const ALL_EVENTS = { tab: "all", showId: null };

export const eventsMethods = {
  eventsVals() {
    const s = this.state;
    return {
      isEvents: s.screen === "events",
      eventsPage: s.eventsPage,
      openEvents: (tab, showId = null) => {
        this.setState({ screen: "events", eventsPage: { tab, showId } });
        window.scrollTo?.(0, 0);
      },
    };
  },
};
