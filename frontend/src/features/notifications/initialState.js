// Notifications inbox, empty until the server's list loads. History loads itself (HistoryTab.tsx).
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} logic */
export function notificationsInitialState(logic) {
  return {
    nTab: "inbox",
    confirmAll: false,
    bell: false,
    bellAll: false,
    nCat: "All",
    nUnread: false,
    nOpen: null,
    // Filled from the server once signed in (serverNotifications.ts).
    notifs: [],
  };
}
