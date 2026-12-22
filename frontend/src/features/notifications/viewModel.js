// View model for notifications: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

import saboAvatarUrl from "../../assets/sabo-avatar.svg";
import { loadServerNotifications, saveRead } from "./serverNotifications";

const CHECK_SERVER_EVERY_MS = 60 * 1000;

export const notificationsMethods = {
  /** From sign-in to sign-out: fetch the server's notifications now and every minute. */
  startServerNotifications() {
    this.stopServerNotifications();
    this._notificationTimer = setInterval(() => this.refreshServerNotifications(), CHECK_SERVER_EVERY_MS);
    this.refreshServerNotifications();
  },

  stopServerNotifications() {
    clearInterval(this._notificationTimer);
    this._notificationTimer = null;
    this._serverIdsSeen = null;
    this.setState({ notifs: this.state.notifs.filter((n) => !n.serverId) });
  },

  /** Puts the server's notifications on top of the list. One that arrived since the last check also pops up. */
  async refreshServerNotifications() {
    const timer = this._notificationTimer;
    let latest;
    try {
      latest = await loadServerNotifications();
    } catch {
      return; // Offline or the session ended: the bell keeps what it has, and the next check tries again.
    }
    if (timer !== this._notificationTimer) return; // signed out, or in as someone else, while this was loading
    const seen = this._serverIdsSeen;
    this._serverIdsSeen = new Set(latest.map((n) => n.serverId));
    this.setState({ notifs: latest.concat(this.state.notifs.filter((n) => !n.serverId)) });
    const arrived = seen ? latest.filter((n) => !n.read && !seen.has(n.serverId)) : [];
    if (arrived.length) this.say(arrived[0].title);
  },

  /** Keeps read or unread on the server for its own notifications; the ones made in the app live only in this tab. */
  async saveNotificationsRead(notifications, read) {
    const serverIds = notifications.filter((n) => n.serverId && !!n.read !== read).map((n) => n.serverId);
    if (!serverIds.length) return;
    try {
      await saveRead(serverIds, read);
    } catch (error) {
      this.say(error instanceof Error ? error.message : "Could not save that.");
    }
  },

  /** Notifications: bell, inbox by type, History (audit log). */
  notificationsVals() {
    const s = this.state;

    return {
      ...(() => {
        const mine = s.notifs.filter((n) => n.for === "all" || n.for === s.me),
          unread = mine.filter((n) => !n.read).length;
        const IBG = {
          Tasks: "#fff4bf",
          Sabo: "#0a1f44 url(" + saboAvatarUrl + ") center/cover no-repeat",
          Sales: "#dcfce7",
          Calendar: "#e3eaff",
          Inventory: "#fdecd3",
          Performance: "#ede9fe",
          Bookkeeping: "#d1fae5",
          System: "#eef0f4",
        };
        const markRead = (id, v) => {
          this.setState({ notifs: s.notifs.map((x) => (x.id === id ? Object.assign({}, x, { read: v }) : x)) });
          const t = s.notifs.find((x) => x.id === id);
          if (t) this.saveNotificationsRead([t], v);
          this.log("Notifications", (v ? "Marked read: " : "Marked unread: ") + (t ? t.title : ""));
        };
        const go = (n) => () => {
          const o = {
            notifs: s.notifs.map((x) => (x.id === n.id ? Object.assign({}, x, { read: true }) : x)),
            bell: false,
          };
          if (n.link) {
            o.screen = n.link.screen;
            if (n.link.tab) o.tab = n.link.tab;
            if (n.link.books) o.bk = n.link.books;
            if (n.link.settingsTab) o.settingsTab = n.link.settingsTab;
            if (n.link.cal) o.cal = Object.assign({}, s.cal, n.link.cal, { view: "month" });
          }
          this.setState(o);
          this.saveNotificationsRead([n], true);
          if (n.link && n.link.card && this._sbOpen) this._sbOpen(n.link.card);
          if (n.link && n.link.sabo) this.setState({ sabo: Object.assign({}, this.state.sabo, { tab: n.link.sabo }) });
          this.log("Notifications", "Opened: " + n.title);
        };
        const view = (n) => ({
          icon: n.icon,
          iconBg: IBG[n.cat] || "#eef0f4",
          title: n.title,
          body: n.body,
          time: n.time,
          cat: n.cat,
          linkHint: n.link ? " · opens " + n.linkLabel.replace("Open ", "").replace("in ", "") : "",
          weight: n.read ? 500 : 700,
          bg: n.read ? "transparent" : "var(--sel)",
          dot: n.read ? "transparent" : "#d7263d",
          open: go(n),
          hasLink: !!n.link,
          linkLabel: n.linkLabel || "",
          expanded: s.nOpen === n.id,
          arrow: s.nOpen === n.id ? "▾" : "▸",
          toggle: () => {
            this.setState({
              nOpen: s.nOpen === n.id ? null : n.id,
              notifs: s.notifs.map((x) => (x.id === n.id ? Object.assign({}, x, { read: true }) : x)),
            });
            this.saveNotificationsRead([n], true);
          },
          flipLabel: n.read ? "Mark unread" : "Mark read",
          flip: () => markRead(n.id, !n.read),
        });
        const cats = ["All", "Tasks", "Sales", "Inventory", "Calendar", "Performance", "Bookkeeping", "System"];
        const chipS = (on) =>
          "border: 2px solid var(--ink); border-radius: 999px; padding: 5px 12px; font: 700 12px Inter; cursor: pointer; min-height: 32px; background: " +
          (on ? "var(--ink)" : "var(--card)") +
          "; color: " +
          (on ? "var(--page)" : "var(--ink)");
        const shown = mine.filter((n) => (s.nCat === "All" || n.cat === s.nCat) && (!s.nUnread || !n.read));
        const groups = [
          ["Today", (n) => n.when === 0],
          ["Yesterday", (n) => n.when === 1],
          ["Earlier this week", (n) => n.when > 1],
        ]
          .map(([label, f]) => ({ label, items: shown.filter(f).map(view) }))
          .filter((g) => g.items.length);
        const TC = {
          Tasks: ["📝", "#f5b301"],
          Sales: ["💰", "#16a34a"],
          Inventory: ["🔍", "#ea7a00"],
          Calendar: ["📅", "#1f4fd1"],
          Performance: ["📈", "#7c3aed"],
          Bookkeeping: ["🧾", "#0e7c86"],
          Sabo: ["🤠", "#d7263d"],
          System: ["🛡️", "#9aa3b8"],
        };
        const maxN =
          Math.max.apply(
            null,
            Object.keys(TC).map((c) => mine.filter((n) => n.cat === c).length),
          ) || 1;
        const notifTypes = Object.keys(TC)
          .map((c) => {
            const all = mine.filter((n) => n.cat === c),
              u = all.filter((n) => !n.read).length,
              on = s.nCat === c;
            return {
              l: c,
              icon: TC[c][0],
              c: TC[c][1],
              n: all.length,
              unreadText: u ? u + " unread" : "all read",
              uc: u ? "#e8414f" : "var(--muted)",
              w: Math.round((all.length / maxN) * 100) + "%",
              on: on ? "true" : "false",
              go: () => this.setState({ screen: "notifs", nCat: c, bell: false, bellAll: false }),
              pick: () => this.setState({ nCat: on ? "All" : c }),
              tileStyle:
                "text-align: left; cursor: pointer; border-radius: 12px; padding: 12px; font-family: Inter, sans-serif; color: var(--text); background: " +
                (on ? "var(--sel)" : "var(--card)") +
                "; border: 2px solid " +
                (on ? TC[c][1] : "var(--line)") +
                "; box-shadow: " +
                "var(--raised-rim), var(--raised-box)",
            };
          })
          .filter((t) => t.n > 0)
          .sort((a, b) => b.n - a.n);
        return {
          notifTypes,
          bellAll: s.bellAll,
          toggleBellAll: () => this.setState({ bellAll: !s.bellAll }),
          bellEmpty: mine.length === 0,
          bellAllLabel: !mine.length
            ? "Open the notifications page →"
            : s.bellAll
              ? "Hide breakdown ▴"
              : "See all " + mine.length + " notifications by type ▾",
          unreadCount: unread > 9 ? "9+" : String(unread),
          hasUnread: unread > 0,
          bellAria: "Notifications, " + unread + " unread",
          bellOpen: s.bell,
          unreadText: unread ? unread + " new" : "all caught up",
          toggleBell: () => this.setState({ bell: !s.bell, bellAll: false, menu: false, confirmAll: false }),
          closeBell: () => this.setState({ bell: false, bellAll: false, confirmAll: false }),
          canMarkAll: unread > 0 && !s.confirmAll,
          confirmAll: s.confirmAll,
          unreadNum: unread,
          askAll: () => this.setState({ confirmAll: true }),
          cancelAll: () => this.setState({ confirmAll: false }),
          confirmAllRead: () => {
            this.setState({
              confirmAll: false,
              notifs: s.notifs.map((x) =>
                x.for === "all" || x.for === s.me ? Object.assign({}, x, { read: true }) : x,
              ),
            });
            this.saveNotificationsRead(mine, true);
            this.log("Notifications", "Marked all " + unread + " unread notifications as read");
          },
          openHistory: () => this.setState({ screen: "notifs", nTab: "history", bell: false }),
          nTabs: [
            ["inbox", "Inbox"],
            ["history", "History"],
          ].map(([k, l]) => ({
            l,
            cls: s.nTab === k ? "btn" : "btn2",
            go: () => this.setState({ nTab: k, confirmAll: false }),
          })),
          tabInbox: s.nTab === "inbox",
          tabHistory: s.nTab === "history",
          ...(() => {
            const q = s.hq.trim().toLowerCase(),
              cats = [
                "All",
                "Tasks",
                "Notifications",
                "Sales",
                "Inventory",
                "Calendar",
                "Performance",
                "Bookkeeping",
                "System",
              ];
            const HB = {
              Tasks: "#fff4bf",
              Notifications: "#e3eaff",
              Sales: "#dcfce7",
              Inventory: "#fdecd3",
              Calendar: "#dbeafe",
              Performance: "#ede9fe",
              Bookkeeping: "#d1fae5",
              System: "#eef0f4",
            };
            const HI = {
              Tasks: "📝",
              Notifications: "🔔",
              Sales: "💰",
              Inventory: "🔍",
              Calendar: "📅",
              Performance: "📈",
              Bookkeeping: "🧾",
              System: "🛡️",
            };
            const rows = s.hist.filter(
              (h) =>
                (s.hCat === "All" || h.cat === s.hCat) &&
                (!s.hFrom || h.ts.slice(0, 10) >= s.hFrom) &&
                (!s.hTo || h.ts.slice(0, 10) <= s.hTo) &&
                (!q || (h.text + " " + h.who + " " + h.cat).toLowerCase().indexOf(q) >= 0),
            );
            const chipS = (on) =>
              "border: 2px solid var(--ink); border-radius: 999px; padding: 5px 12px; font: 700 12px Inter; cursor: pointer; min-height: 32px; background: " +
              (on ? "var(--ink)" : "var(--card)") +
              "; color: " +
              (on ? "var(--page)" : "var(--ink)");
            const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const fmt = (ts) => {
              const h = +ts.slice(11, 13),
                ap = h >= 12 ? "PM" : "AM";
              return (
                M[+ts.slice(5, 7) - 1] +
                " " +
                +ts.slice(8, 10) +
                ", " +
                (h % 12 || 12) +
                ":" +
                ts.slice(14, 16) +
                " " +
                ap
              );
            };
            return {
              hq: s.hq,
              hFrom: s.hFrom,
              hTo: s.hTo,
              setHq: (e) => this.setState({ hq: e.target.value }),
              setHFrom: (e) => this.setState({ hFrom: e.target.value }),
              setHTo: (e) => this.setState({ hTo: e.target.value }),
              hCats: cats.map((c) => ({
                l: c,
                on: s.hCat === c ? "true" : "false",
                style: chipS(s.hCat === c),
                go: () => this.setState({ hCat: c }),
              })),
              hRows: rows.map((h) => ({
                ts: fmt(h.ts),
                cat: h.cat,
                who: h.who,
                text: h.text,
                bg: HB[h.cat] || "#eef0f4",
                icon: HI[h.cat] || "•",
              })),
              hCount: rows.length + " of " + s.hist.length + " events",
              hNone: rows.length === 0,
            };
          })(),
          notifTop: mine.slice(0, 6).map(view),
          openAllNotifs: () => this.setState({ screen: "notifs", bell: false }),
          isNotifs: s.screen === "notifs",
          notifCats: cats
            .map((c) => ({
              l: c,
              n: c === "All" ? mine.length : mine.filter((n) => n.cat === c).length,
              on: s.nCat === c ? "true" : "false",
              style: chipS(s.nCat === c),
              go: () => this.setState({ nCat: c }),
            }))
            .filter((c) => c.l === "All" || c.n > 0),
          toggleUnreadOnly: () => this.setState({ nUnread: !s.nUnread }),
          unreadOnlyS: s.nUnread ? "true" : "false",
          unreadOnlyStyle: chipS(s.nUnread),
          notifGroups: groups,
          noNotifs: groups.length === 0,
        };
      })(),
    };
  },
};
