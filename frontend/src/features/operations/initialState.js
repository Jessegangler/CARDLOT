// Operations hub state: the open tab and forms.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function operationsInitialState(_logic) {
  return {
    ops: {
      tab: "miles",
      expenseOpen: false,
      /** What the expense form starts with, for a renewed paper; null for an empty form. */
      expenseStart: null,
      expensesSaved: 0,
      partnerMoneyOpen: false,
    },
  };
}
