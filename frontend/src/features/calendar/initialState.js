// Calendar state. It opens on today, with no events: they live in this browser tab until the server can save them.
// BACKEND (calendar): load the events from the server and save them there. See the plan issue for the table.

import { BLANK_FORM } from "./events";

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function calendarInitialState(_logic) {
  const today = new Date();
  return {
    cal: { view: "month", y: today.getFullYear(), m: today.getMonth(), d: today.getDate() },
    hidden: {},
    flash: 0,
    dbl: null,
    open: null,
    adding: false,
    form: BLANK_FORM,
    /** The event being changed in the form, null while adding a new one. */
    editing: null,
    formTried: false,
    events: [],
  };
}
