// Calendar state. It opens on today. The events come from the server once signed in (calendarApi.ts, #150), shared
// by every partner.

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
    /** Days papers in Documents expire (#234): shown with the events, changed only there. */
    paperDates: [],
    /** Card shows and streams, from the server: calendarApi.ts, CalendarShow. */
    calShows: [],
  };
}
