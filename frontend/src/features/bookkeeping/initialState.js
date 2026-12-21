// Bookkeeping: which screen is open, and what it is focused on (a payout id or a bank account id).
// Everything else is loaded from the API by the screens themselves (features/bookkeeping/screens).

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function bookkeepingInitialState(_logic) {
  return {
    bk: { tab: "home", focus: undefined },
  };
}
