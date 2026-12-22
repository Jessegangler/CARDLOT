// Home: each partner's to-do list and the sticky-note board. They live only in this tab until the server keeps them.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function homeInitialState(_logic) {
  return {
    tasks: { Jesse: [], Jaren: [], Lucas: [] },
    notes: [],
    /** The recap whose sticky note was clicked and who is watching it ({period, viewer}), until Performance has opened it. */
    recapToOpen: null,
  };
}
