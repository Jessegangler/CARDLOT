// App shell state: current screen, signed-in partner, toast, menus, themes.
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('./appLogic.js').AppLogic} logic */
export function appInitialState(logic) {
  return {
    /** "starting" until the server says whether to show the sign-in screen. */
    screen: "starting",
    /** The open page of Performance (PerformanceView.tsx). */
    perfPage: "overview",
    /** The signed-in person's key (their username, capitalized); meName is the name shown. */
    me: "",
    meName: "",
    /** The partner picked under "Signed in as" on Home, while sign-in is off; "" before anyone picks. */
    tryingAs: "",
    /** The signed-in person's picture_url, or null for their letter. */
    mePicture: null,
    /** From /api/auth/me: whether sign-in is on (CARDLOT_SIGN_IN), or null before it answers. Only on shows Log out. */
    signInOn: null,
    moreBusinesses: false,
    /** The signed-in person's number, and their role with its name. What they may do is in lib/whoIsIn.ts. */
    meId: null,
    role: "",
    roleName: "",
    /** The name of who looks at CARDLOT as this person, or "" (SeeingAsBanner.tsx). */
    seenBy: "",
    toast: "",
    loginName: "",
    loginPassword: "",
    loginError: "",
    loginBusy: false,
    /** After a right password: "code" asks for their code, "setUp" lets them set up the second step first. */
    loginStep: "",
    loginCode: "",
    themePick: false,
    themes: logic.loadThemes(),
    menu: false,
    dark: false,
  };
}
