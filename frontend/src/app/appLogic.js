/* ==========================================================================
   AppLogic: the single state owner for the whole app (ported from the mockup's DCLogic class).
   - State is split by feature: app/initialState.js plus features/<name>/initialState.js.
   - Handlers and per-feature view values live in features/<name>/viewModel.js and are mixed in below.
   - renderVals() builds the view model (v) every view reads; useAppLogic() re-renders on setState().
   - Never show made-up data: what isn't connected yet shows lib/NotConnected.tsx. The BACKEND comments (indexed
     in docs/backend-notes.md) name the API call it waits for.
   - Roles (B0): Jesse posts, reverses and locks the books; Lucas and Jaren upload, enter and start drafts.
     Enforce on the server, not only in the UI.
   - Never store account, card or ID numbers in code or fixtures.
   ========================================================================== */

import { currentAccount, setAccount } from "../lib/account";
import { onRefused } from "../lib/apiClient";
import { can, setPermissions, setSeeingAs } from "../lib/whoIsIn";
import { ROLE_NAMES } from "../features/settings/usersApi";
import { invitationToken, newEmailToken, passwordLinkToken } from "./passwordLink";
import { appInitialState } from "./initialState.js";
import { addressOf, hasOpenPage, insteadOf, opening, pageAt, turnedOffPage } from "./pageAddress";
import { colorOf, loadTeam, nameOf, setTeam } from "../lib/team";
import { inventoryInitialState } from "../features/inventory/initialState.js";
import { calendarInitialState } from "../features/calendar/initialState.js";
import { operationsInitialState } from "../features/operations/initialState.js";
import { saboInitialState } from "../features/sabo/initialState.js";
import { notificationsInitialState } from "../features/notifications/initialState.js";
import { bookkeepingInitialState } from "../features/bookkeeping/initialState.js";
import { ALL_EVENTS, eventsMethods } from "../features/events/viewModel.js";
import { homeInitialState } from "../features/home/initialState.js";
import { bookkeepingMethods } from "../features/bookkeeping/viewModel.js";
import { homeMethods } from "../features/home/viewModel.js";
import { inventoryMethods } from "../features/inventory/viewModel.js";
import { operationsMethods } from "../features/operations/viewModel.js";
import { saboMethods } from "../features/sabo/viewModel.js";
import { calendarMethods } from "../features/calendar/viewModel.js";
import { notificationsMethods } from "../features/notifications/viewModel.js";
import {
  displayName,
  loadMe,
  personKey,
  removePicture,
  restoreSession,
  signIn,
  signOut,
  uploadPicture,
} from "./session";

/** The browser keeps each person's theme under this, followed by their personKey. */
const THEME_KEY = "cardlot.theme.";

/**
 * The app's state and behaviour, ported from the mockup's single component.
 * React renders `renderVals()`; `setState` merges a patch (shallow) and asks React to re-render.
 * Feature logic lives in features/<feature>/viewModel.js and is mixed in below.
 */
export class AppLogic {
  /** @param {() => void} onChange called after every state change */
  constructor(onChange) {
    this._onChange = onChange || (() => {});
    this.state = {};
    this.state = {
      ...appInitialState(this),
      ...inventoryInitialState(this),
      ...calendarInitialState(this),
      ...operationsInitialState(this),
      ...saboInitialState(this),
      ...notificationsInitialState(this),
      ...bookkeepingInitialState(this),
      ...homeInitialState(this),
      eventsPage: ALL_EVENTS,
    };
    this.resumeSession();
  }

  /** Signs the user straight in if the server allows it (see session.ts), or else shows the sign-in screen. */
  async resumeSession() {
    if (passwordLinkToken() || invitationToken() || newEmailToken()) {
      this.setState({ screen: "login" }); // the link from the email opens its own page there, signed in or not
      return;
    }
    const user = await restoreSession();
    if (typeof user === "string") {
      this.setState({ screen: "login", loginStep: user });
      return;
    }
    if (!user) {
      this.setState({ screen: "login" });
      return;
    }
    if (this.isSomeoneElse(user)) {
      window.location.reload();
      return;
    }
    this.takeAccess(user);
    this.setState({
      ...pageAt(window.location.hash, this.state),
      me: personKey(user),
      meName: displayName(user),
      loginPassword: "",
    });
    this.signedIn(user);
  }

  /** After any sign-in: the picture, and whether sign-in is on, which decides if Log out shows. */
  signedIn(user) {
    this.setState({ mePicture: user.picture_url || null });
    onRefused(() => this.refreshAccess());
    this.startServerNotifications();
    this.loadHomeBoard();
    this.loadHomeSettings();
    this.loadCalendar();
    loadMe().then(
      (me) =>
        this.setState({
          signInOn: !!me.sign_in_on,
          moreBusinesses: !!me.more_businesses,
          mePicture: me.picture_url || null,
        }),
      () => undefined, // Without an answer, Log out stays hidden: the safe side while testing.
    );
  }

  /** This page was opened by another person, or for another business, and may still hold what was theirs (#443). Then it
   * has to load again. The one before is remembered after Log out for this. */
  isSomeoneElse(user) {
    return currentAccount() !== "" && currentAccount() !== (user.account ?? "");
  }

  /** What this person may do, before the first page opens and after a change. */
  takeAccess(user) {
    setPermissions(user.permissions);
    setSeeingAs(user.seen_by ? displayName(user) : "");
    setAccount(user.account);
    this.setState({
      meId: user.id,
      role: user.role,
      roleName: user.business_role || ROLE_NAMES[user.role] || "",
      seenBy: user.seen_by || "",
    });
  }

  /** Their role may have changed while CARDLOT was open: the menus follow, and a page they lost closes. */
  async refreshAccess() {
    if (this._refreshingAccess) return;
    this._refreshingAccess = true;
    const { meId } = this.state;
    try {
      const user = await loadMe();
      if (meId !== this.state.meId) return;
      // Someone else signed in from another tab: what is saved here would go under their name, so open as them.
      // Or a new role needs the second step first.
      if (meId && (user.id !== meId || this.isSomeoneElse(user) || user.second_step_missing)) window.location.reload();
      else this.takeAccess(user);
    } catch {
      // Offline or signed out: the next answer, or the sign-in screen, puts it right.
    } finally {
      this._refreshingAccess = false;
    }
  }

  async changePicture(file) {
    if (!file) return;
    try {
      const user = await uploadPicture(file);
      this.setState({ mePicture: user.picture_url || null });
      this.say("Picture saved.");
    } catch (error) {
      this.say(error instanceof Error ? error.message : "That picture could not be saved.");
    }
  }

  async dropPicture() {
    try {
      await removePicture();
      this.setState({ mePicture: null });
      this.say("Picture removed.");
    } catch (error) {
      this.say(error instanceof Error ? error.message : "The picture could not be removed.");
    }
  }

  async signIn() {
    const s = this.state;
    if (s.loginBusy) return;
    this.setState({ loginBusy: true, loginError: "" });
    try {
      const user = await signIn(s.loginName || "", s.loginPassword || "", s.loginCode || "");
      if (typeof user === "string") {
        this.setState({ loginStep: user });
        return;
      }
      if (this.isSomeoneElse(user)) {
        window.location.reload();
        return;
      }
      this.takeAccess(user);
      this.setState({
        screen: "home",
        menu: false,
        me: personKey(user),
        meName: displayName(user),
        loginPassword: "",
        loginStep: "",
        loginCode: "",
      });
      this.signedIn(user);
    } catch (error) {
      this.setState({ loginCode: "", loginError: error instanceof Error ? error.message : "Sign-in failed." });
    } finally {
      this.setState({ loginBusy: false });
    }
  }

  /** The second step is set up, so everything opens. */
  secondStepReady() {
    this.setState({ screen: "starting", loginPassword: "", loginStep: "" });
    return this.resumeSession();
  }

  /** They picked a business. Another one than before loads the page again, so nothing of the first one stays. */
  businessPicked() {
    this.setState({ screen: "starting", loginStep: "" });
    return this.resumeSession();
  }

  async signOut() {
    try {
      await signOut();
    } catch {
      this.say("You are still signed in: the server can't be reached. Try again when it can.");
      return;
    }
    this.stopServerNotifications();
    onRefused(null);
    setPermissions(undefined);
    setSeeingAs("");
    setTeam(null);
    this.setState({
      screen: "starting",
      menu: false,
      settingsMenu: false,
      me: "",
      meName: "",
      tryingAs: "",
      mePicture: null,
      signInOn: null,
      meId: null,
      role: "",
      roleName: "",
      seenBy: "",
      loginPassword: "",
      loginStep: "",
      loginCode: "",
      homeSettings: null,
    });
    await this.resumeSession();
  }

  /** A search result: a card or sale opens the card window, an entry or receipt its entry, a payout the payouts. */
  openFound(found) {
    if (found.card_id) this.setState({ foundCardId: found.card_id, foundEntryId: null });
    else if (found.entry_id) this.setState({ foundEntryId: found.entry_id, foundCardId: null });
    else if (found.payout_id) {
      this.setState({ screen: "bookkeeping", bk: { tab: "payouts", focus: found.payout_id }, menu: false });
    }
  }

  /** A page found by name, in the same link shape notifications use; Settings pages pick their tab. */
  openPage(link) {
    if (link.settings) {
      this.setState({
        screen: "settings",
        settingsTab: link.settings,
        connect: null,
        menu: false,
        settingsMenu: false,
      });
      return;
    }
    const o = { screen: link.screen, menu: false, bell: false };
    if (link.tab) o.tab = link.tab;
    if (link.screen === "inventory") o.cardsSearch = null;
    if (link.books) o.bk = link.books;
    if (link.ops) o.ops = Object.assign({}, this.state.ops, { tab: link.ops });
    if (link.screen === "events") o.eventsPage = link.events ?? ALL_EVENTS;
    if (link.screen === "performance") o.perfPage = "overview";
    this.setState(o);
    window.scrollTo?.(0, 0);
  }

  /** Merge a partial state, like React's class setState. Every way to a page comes through here, so a page this person
   * may not open never does. */
  setState(patch) {
    this.state = { ...this.state, ...patch };
    const instead = insteadOf(this.state);
    if (instead) this.state = { ...this.state, ...instead };
    this.keepAddress();
    this._onChange();
    if (instead?.screen === "home") this.say("Your role can't open that page.");
  }

  /** Puts the open page in the address bar (pageAddress.ts). A new page adds a step for the browser's back button. */
  keepAddress() {
    const address = addressOf(this.state);
    if (address === null || address === this._address) return;
    if (this._address === undefined) window.history.replaceState(null, "", address);
    else window.history.pushState(null, "", address);
    this._address = address;
  }

  /** Follows the browser's back and forward buttons, closing any menu or window over the page. Returns the undo. */
  followBrowser() {
    const follow = () => {
      if (addressOf(this.state) === null) return;
      const page = pageAt(window.location.hash, this.state);
      this._address = addressOf({ ...this.state, ...page });
      // Going back to a page they may not open any more: this step becomes the page they get.
      if (insteadOf({ ...this.state, ...page })) this._address = undefined;
      this.setState({
        ...page,
        ops: { ...(page.ops ?? this.state.ops), expenseOpen: false, partnerMoneyOpen: false },
        ...{ menu: false, settingsMenu: false, bell: false, foundCardId: null, foundEntryId: null },
        ...{ bulkOpen: false, purchaseOpen: false, tradeOpen: false, gradingOpen: false, saleOpen: false },
        ...{ whatnotOpen: false, showCashOpen: false, resellCards: [] },
      });
    };
    window.addEventListener("popstate", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      clearTimeout(this._toast); // or it goes off when there is no page any more
    };
  }

  loadThemes() {
    // Everyone who picked a theme in this browser, not only the three partners. Without a pick it is Light.
    const t = {};
    try {
      Object.keys(window.localStorage)
        .filter((key) => key.startsWith(THEME_KEY))
        .forEach((key) => (t[key.slice(THEME_KEY.length)] = window.localStorage.getItem(key)));
    } catch (e) {}
    return t;
  }

  saveTheme(user, th) {
    try {
      // Someone who only looks doesn't change it for the person whose CARDLOT this is.
      if (!this.state.seenBy) window.localStorage.setItem(THEME_KEY + user, th);
    } catch (e) {}
    this.setState({ themes: Object.assign({}, this.state.themes, { [user]: th }) });
  }

  say(t) {
    clearTimeout(this._toast);
    this.setState({ toast: t });
    this._toast = setTimeout(() => this.setState({ toast: "" }), 3200);
  }

  /**
   * Everything the views render, for the current state. Each feature contributes its own values;
   * later features win on a name clash, the same order as the mockup.
   */
  renderVals() {
    const s = this.state;
    return {
      ...this.shellVals(),
      ...this.homeVals(),
      ...this.notificationsVals(),
      ...this.calendarVals(),
      ...this.inventoryVals(),
      ...this.eventsVals(),
      ...this.booksVals(s),
      ...this.saboVals(s),
      ...this.opsVals(s),
    };
  }

  /** App shell: navigation, sign-in, partner menu, themes, toast. */
  shellVals() {
    const s = this.state;
    const set = (o) => () => this.setState(o);
    const navDefs = [
      ["performance", "Performance"],
      ["inventory", "Inventory"],
      ["events", "Events"],
      ["bookkeeping", "Bookkeeping"],
      ["ops", "Operations"],
      ["sabo", "Sabo"],
    ];
    const nav = navDefs
      .filter(([screen]) => hasOpenPage(screen))
      .map(([k, l]) => ({
        label: l,
        isOpen: s.screen === k,
        cls: s.screen === k ? "nb nbOn" : "nb",
        go: () =>
          this.setState(
            opening({ ...this.state, screen: k, tab: "dash", perfPage: "overview", eventsPage: ALL_EVENTS }),
          ),
      }));
    return {
      nav,
      screenKey: s.screen,
      // A page of something the business turned off says so, until this person opens it anyway.
      isTurnedOff: turnedOffPage(s) !== null && turnedOffPage(s) !== s.openedAnyway,
      openAnyway: () => this.setState({ openedAnyway: turnedOffPage(this.state) }),
      // me: the stable key for themes, to-dos, notes and notifications; meName: the name to show.
      me: s.me,
      meName: s.meName || s.me,
      role: s.role,
      seenBy: s.seenBy,
      meId: s.meId,
      canPost: can("post"),
      // Who the account circle shows. A partner picked on Home has no picture there: the picture is the login's.
      accountName: (s.tryingAs && nameOf(s.tryingAs)) || s.meName || s.me,
      accountColor: colorOf(s.me),
      accountPicture: s.tryingAs ? null : s.mePicture,
      canChangePicture: !s.tryingAs,
      meRole: s.roleName,
      signInOn: !!s.signInOn,
      changePicture: (file) => this.changePicture(file),
      dropPicture: () => this.dropPicture(),
      toast: s.toast,
      isLogin: s.screen === "login",
      isStarting: s.screen === "starting",
      isPerf: s.screen === "performance",
      perfPage: s.perfPage,
      openPerfPage: (page) => this.setState({ perfPage: page }),
      showChrome: s.screen !== "login" && s.screen !== "starting",
      toggleMenu: () => this.setState({ menu: !s.menu, settingsMenu: false, bell: false, themePick: false }),
      closeMenu: set({ menu: false, themePick: false }),
      menuOpen: s.menu,
      // The account menu (the round button): picture, theme and the Settings pages (features/settings).
      toggleSettingsMenu: () =>
        this.setState({ settingsMenu: !s.settingsMenu, menu: false, bell: false, themePick: false }),
      closeSettingsMenu: set({ settingsMenu: false, themePick: false }),
      settingsMenuOpen: !!s.settingsMenu,
      openSettings: (tab) =>
        this.setState({ screen: "settings", settingsTab: tab, connect: null, settingsMenu: false, menu: false }),
      isSettings: s.screen === "settings",
      settingsTab: s.settingsTab || "notifications",
      // The service whose guide a button elsewhere asked for. Closing the guide goes back to that page.
      connect: s.connect ?? null,
      leaveGuide: () => {
        this.setState({ connect: null });
        window.history.back();
      },
      saySettings: (text) => this.say(text),
      setMeName: (name) => {
        this.setState({ meName: name });
        const redraw = () => this.setState({});
        loadTeam().then(redraw, redraw); // your board has your name on it
      },
      // Search from anywhere (features/search): what a result opens.
      openFound: (found) => this.openFound(found),
      openPage: (link) => this.openPage(link),
      searchAllCards: (text) =>
        this.setState({ screen: "inventory", tab: "db", cardsSearch: { text, at: Date.now() }, menu: false }),
      foundCardId: s.foundCardId ?? null,
      foundEntryId: s.foundEntryId ?? null,
      closeFound: () => this.setState({ foundCardId: null, foundEntryId: null }),
      cardsSearch: s.cardsSearch ?? null,
      goOps: (tab) => this.setState({ screen: "ops", ops: Object.assign({}, s.ops, { tab }), menu: false }),
      themeCls: "th-" + (s.themes[s.me] || "light"),
      themePickOpen: s.themePick,
      toggleThemePick: () => this.setState({ themePick: !s.themePick }),
      themeArrow: s.themePick ? "▴" : "▾",
      curThemeName: { light: "Light", lights: "Lights out", dim: "Dim", night: "Night game" }[
        s.themes[s.me] || "light"
      ],
      curSwatch: {
        light: "linear-gradient(135deg,#ffffff 50%,#eef1f7 50%)",
        lights: "linear-gradient(135deg,#000 50%,#16181c 50%)",
        dim: "linear-gradient(135deg,#15202b 50%,#1e2732 50%)",
        night: "linear-gradient(135deg,#0a1840,#070d24 60%,#3a0d1c)",
      }[s.themes[s.me] || "light"],
      themeOpts: [
        ["light", "Light", "linear-gradient(135deg,#ffffff 50%,#eef1f7 50%)"],
        ["lights", "Lights out", "linear-gradient(135deg,#000 50%,#16181c 50%)"],
        ["dim", "Dim", "linear-gradient(135deg,#15202b 50%,#1e2732 50%)"],
        [
          "night",
          "Night game",
          "radial-gradient(circle at 20% 10%,rgba(122,215,255,.8),transparent 45%),linear-gradient(135deg,#0a1840,#070d24 60%,#3a0d1c)",
        ],
      ].map(([k, l, sw]) => {
        const on = (s.themes[s.me] || "light") === k;
        return {
          l,
          swatch: sw,
          on: on ? "true" : "false",
          go: () => this.saveTheme(s.me, k),
          style:
            "text-align: left; padding: 6px; border-radius: 10px; cursor: pointer; background: var(--card); color: var(--text); border: 2px solid " +
            (on ? "#d7263d" : "var(--line)") +
            "; box-shadow: " +
            (on ? "0 0 0 3px rgba(215,38,61,.18)" : "none"),
        };
      }),
      goLogin: () => this.signOut(),
      goHome: set({ screen: "home", menu: false }),
      setLoginName: (e) => this.setState({ loginName: e.target.value }),
      setLoginPassword: (e) => this.setState({ loginPassword: e.target.value }),
      setLoginCode: (loginCode) => this.setState({ loginCode }),
      backToPassword: () => this.setState({ loginStep: "", loginCode: "", loginPassword: "", loginError: "" }),
      secondStepReady: () => this.secondStepReady(),
      businessPicked: () => this.businessPicked(),
      switchBusiness: s.moreBusinesses ? set({ screen: "login", loginStep: "pick", settingsMenu: false }) : null,
      submitSignIn: (e) => {
        e.preventDefault();
        this.signIn();
      },
      loginName: s.loginName,
      loginPassword: s.loginPassword,
      loginError: s.loginError,
      loginBusy: s.loginBusy,
      loginStep: s.loginStep,
      loginCode: s.loginCode,
    };
  }
}

Object.assign(
  AppLogic.prototype,
  homeMethods,
  calendarMethods,
  notificationsMethods,
  inventoryMethods,
  eventsMethods,
  bookkeepingMethods,
  saboMethods,
  operationsMethods,
);
