// Operations hub state: the open tab and forms.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function operationsInitialState(_logic) {
  return {
    ops: {
      tab: "miles",
      expenseOpen: false,
      partnerMoneyOpen: false,
    },
  };
}
