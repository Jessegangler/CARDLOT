// App shell state: current screen, signed-in partner, toast, menus, themes.
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('./appLogic.js').AppLogic} logic */
export function appInitialState(logic) {
  return {
    screen: "login",
    me: "",
    /** Server role (B0): "approver" posts, reverses and locks; "partner" drafts; "accountant" reads. */
    role: "",
    toast: "",
    loginName: "",
    loginPassword: "",
    loginError: "",
    loginBusy: false,
    themePick: false,
    themes: logic.loadThemes(),
    menu: false,
    dark: false,
  };
}
