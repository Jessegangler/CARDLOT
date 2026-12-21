// Performance filters.
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function performanceInitialState(_logic) {
  return {
    perf: {
      period: "90",
      metric: "sales",
      month: null,
      picks: [],
      hov: null,
      lot: null,
      ch: null,
      sport: null,
      dim: "sport",
      slice: null,
      fee: null,
    },
  };
}
