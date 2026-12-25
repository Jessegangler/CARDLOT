// Home: each partner's to-do list and the sticky-note board, loaded from the server once signed in (#149).

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function homeInitialState(_logic) {
  return {
    tasks: { Jesse: [], Jaren: [], Lucas: [] },
    notes: [],
    /** The note that was just thrown away, for as long as it can be brought back. */
    thrownNote: null,
    noteSubjects: [],
    noteFilter: "all",
    /** The recap whose sticky note was clicked and who is watching it ({period, viewer}), until Performance has opened it. */
    recapToOpen: null,
  };
}
