// View model for bookkeeping: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

import { XJR, XAT, demoYtd } from "./mockData.js";
export const bookkeepingMethods = {
  bkData() {
    const C = (serial, title, sold, ship, fees, label, cost) => ({ serial, title, sold, ship, fees, label, cost });
    const pays = [
      {
        id: "p1",
        ch: "eBay",
        ref: "eBay Payout MOCK-1218",
        date: "Dec 18",
        dep: "Dec 19",
        file: "eBay payout CSV, Dec 18 (22 lines)",
        fAcc: "6041 eBay Fees",
        sAcc: "4110 eBay Shipping Income",
        hAcc: "6045 eBay Holds and Reserves",
        hold: 0,
        cards: [
          C("CL-000431", "2025 Topps Finest Cooper Flagg Finishers RC", 16.99, 1.0, 2.71, 0.68, 4.1),
          C("CL-000502", "2024 Prizm Victor Wembanyama Silver", 54.0, 1.0, 7.74, 0.68, 22.0),
          C(null, 'Listing title: "Paul Skenes 2024 Bowman Chrome Refractor"', 12.5, 1.0, 2.24, 0.68, null),
          C("CL-000377", "2023 Topps Chrome Elly De La Cruz RC", 9.99, 1.0, 1.89, 0.68, 3.25),
          C("CL-000488", "2022 Select Brock Purdy Concourse RC", 7.5, 1.0, 1.56, 0.68, 2.4),
        ],
        pick: [
          ["CL-000519", "2024 Bowman Chrome Paul Skenes Refractor", 5.75, "Title match 92%"],
          ["CL-000520", "2024 Bowman Chrome Paul Skenes Base", 1.9, "Title match 71%"],
        ],
      },
      {
        id: "p2",
        ch: "Whatnot",
        ref: "Whatnot Payout MOCK-1214",
        date: "Dec 14",
        dep: "Dec 16",
        file: "Whatnot Ledger CSV, Dec 14 (11 lines)",
        fAcc: "6042 Whatnot Fees",
        sAcc: "4111 Whatnot Shipping Income",
        hAcc: "6046 Whatnot Holds",
        hold: 0,
        cards: [
          C("CL-000301", "2023 Bowman Jackson Holliday 1st Bowman", 18.0, 0, 1.97, 0, 6.0),
          C("CL-000318", "2024 Topps Shohei Ohtani Base", 6.0, 0, 0.83, 0, 1.1),
          C("CL-000322", "2023 Prizm CJ Stroud RC", 11.0, 0, 1.32, 0, 3.8),
          C("CL-000340", "2024 Upper Deck Connor Bedard Young Guns", 24.0, 0, 2.51, 0, 9.5),
        ],
      },
      {
        id: "p3",
        ch: "eBay",
        ref: "eBay Payout MOCK-1220",
        date: "Dec 20",
        dep: "Dec 21",
        file: "eBay payout CSV, Dec 20 (14 lines)",
        fAcc: "6041 eBay Fees",
        sAcc: "4110 eBay Shipping Income",
        hAcc: "6045 eBay Holds and Reserves",
        hold: 24.99,
        holdWhy: "Case opened on CL-000377: item not received",
        cards: [
          C("CL-000412", "2024 Topps Chrome Jackson Merrill RC", 21.5, 1.0, 3.46, 0.68, 6.0),
          C("CL-000455", "2023 Prizm Anthony Edwards Silver", 38.0, 1.0, 5.7, 0.68, 14.25),
          C("CL-000466", "2024 Donruss Caleb Williams Rated Rookie", 8.25, 1.0, 1.66, 0.68, 2.1),
        ],
      },
    ];
    pays.forEach((p) => {
      const t = (k) => Math.round(p.cards.reduce((a, c) => a + (c[k] || 0), 0) * 100) / 100;
      p.sold = t("sold");
      p.ship = t("ship");
      p.fees = t("fees");
      p.label = t("label");
      p.net = Math.round((p.sold + p.ship - p.fees - p.label - p.hold) * 100) / 100;
    });
    const P = {};
    pays.forEach((p) => {
      P[p.id] = p;
    });
    const lines = [
      {
        id: "l0",
        date: "Dec 21",
        text: "EBAY COM PAYMENTS P-MOCK1220",
        amt: P.p3.net,
        pay: "p3",
        how: "Payout ID in the bank text",
        onlyAfter: 1,
      },
      {
        id: "l1",
        date: "Dec 19",
        text: "EBAY COM PAYMENTS P-MOCK1218",
        amt: P.p1.net,
        pay: "p1",
        how: "Payout ID in the bank text",
      },
      {
        id: "l2",
        date: "Dec 18",
        text: "USPS PO SAGINAW MI",
        amt: -14.6,
        sug: "Shipping and postage (5300)",
        how: "Saved rule: USPS → 5300",
      },
      {
        id: "l3",
        date: "Dec 17",
        text: "XERO US INV",
        amt: -29.0,
        sug: "Subscriptions (6110)",
        how: "Saved rule: same amount and day each month",
      },
      { id: "l4", date: "Dec 16", text: "VENMO - PAYMENT", amt: -60.0, guess: "transfer" },
      {
        id: "l8",
        date: "Dec 16",
        text: "WHATNOT INC PAYOUT",
        amt: P.p2.net,
        pay: "p2",
        how: "Same amount within 3 days of the payout",
      },
      { id: "l5", date: "Dec 15", text: "DEPOSIT", amt: 240.0, guess: "showsell" },
      {
        id: "l6",
        date: "Dec 14",
        text: "EBAY O*MOCK-ORDER",
        amt: -45.2,
        sug: "Card purchase: draft from Lucas, Dec 14",
        how: "Same amount and order number",
      },
      { id: "l7", date: "Dec 12", text: "TARGET SAGINAW MI", amt: -18.37, guess: "expense" },
      { id: "l9", date: "Dec 20", text: "SQ *SAGINAW CARD SHOW", amt: -40.0, guess: "expense", onlyFeed: true },
      {
        id: "l10",
        date: "Dec 20",
        text: "USPS PO SAGINAW MI",
        amt: -9.85,
        sug: "Shipping and postage (5300)",
        how: "Saved rule: USPS → 5300",
        onlyFeed: true,
      },
    ];
    return { pays, P, lines };
  },

  booksVals(s) {
    const b = s.bk,
      set = (o) => this.setState({ bk: Object.assign({}, this.state.bk, o) });
    const m2 = (v) =>
      (v < 0 ? "−$" : "$") +
      Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const isJ = s.role === "approver",
      onlyJ = () => this.say("Only Jesse can post, reverse and lock. " + s.me + " can look, upload and start drafts.");
    const D = this.bkData(),
      P = D.P;
    const live = D.pays.filter((p) => p.id !== "p3" || b.up >= 1),
      wait = live.filter((p) => !b.done[p.id]);
    const lines = D.lines
      .filter((l) => (!l.onlyAfter || b.up >= l.onlyAfter) && (!l.onlyFeed || b.feedOn))
      .sort((x, y) => (y.onlyFeed ? 1 : 0) - (x.onlyFeed ? 1 : 0));
    const lst = (l) => b.lines[l.id] || (l.pay ? (b.done[l.pay] ? "rec" : "waitpay") : l.sug ? "sug" : "open");
    const unrec = lines.filter((l) => lst(l) !== "rec"),
      clearing = lines.filter((l) => lst(l) === "clear");
    const go = (tab, o) => () => set(Object.assign({ tab, what: null, ev: null, menu: null }, o || {}));
    // ---------- upload (the centerpiece) ----------
    const STEPS = [
      "Read the eBay payout CSV: 14 lines, payout MOCK-1220, not imported before",
      "Sorted every line: 3 orders, 3 labels, 7 fees, 1 hold",
      "Matched all 3 orders to cards by Custom Label (serial number)",
      "Pulled each card's cost from inventory: price paid plus grading",
      "Wrote the payout entry and the COGS entry, every line dated from the file",
      "Found the bank deposit (Dec 21, " + m2(P.p3.net) + "). It reconciles when you approve",
    ];
    const bkUpload = () => {
      if (b.read) return;
      if (b.up >= 1) {
        set({
          refused: "Refused: eBay Payout MOCK-1220 is already imported (same payout ID). Nothing was added twice.",
        });
        this.say("That payout is already in. Nothing imported twice.");
        return;
      }
      set({ read: 1, refused: "" });
      let k = 1;
      const tick = () => {
        k++;
        if (k <= STEPS.length) {
          set({ read: k });
          this._bkT = setTimeout(tick, 520);
        } else {
          this._bkT = setTimeout(() => {
            set({ read: 0, up: 1, tab: "review", cur: "p3" });
            this.log(
              "Bookkeeping",
              s.me + " uploaded eBay payout CSV (MOCK-1220). App filled in 3 sales and their COGS",
            );
            this.say("Payout filled in. Check it and approve.");
          }, 700);
        }
      };
      this._bkT = setTimeout(tick, 520);
    };
    // ---------- review screen ----------
    const p = P[b.cur] && !b.done[b.cur] && (b.cur !== "p3" || b.up >= 1) ? P[b.cur] : wait[0];
    let rv = { bkHasPay: false };
    if (p) {
      const fix = b.fix[p.id],
        pk = p.pick ? p.pick.find((x) => x[0] === fix) : null;
      const cards = p.cards.map((c) =>
        c.serial ? c : pk ? Object.assign({}, c, { serial: pk[0], title: pk[1], cost: pk[2], picked: true }) : c,
      );
      const unsure = cards.some((c) => !c.serial),
        cost = cards.reduce((a, c) => a + (c.cost || 0), 0);
      const rows = cards.map((c) => {
        const after = c.sold + c.ship - c.fees - c.label;
        return {
          serial: c.serial || "?",
          title: c.title,
          sold: m2(c.sold),
          ship: m2(c.ship),
          fees: m2(c.fees),
          label: m2(c.label),
          cost: c.cost == null ? "pick card" : m2(c.cost),
          profit: c.cost == null ? "—" : m2(after - c.cost),
          pc: c.cost == null ? "var(--muted)" : after - c.cost >= 0 ? "#15803d" : "#d7263d",
          bg: !c.serial ? "#fff3c4" : c.picked ? "#e7f8ee" : "transparent",
          fg: !c.serial ? "#3b2f00" : "var(--text)",
          unsure: !c.serial,
          picked: !!c.picked,
        };
      });
      const L = (acc, desc, dr, cr) => ({ acc, desc, dr: dr ? m2(dr) : "", cr: cr ? m2(cr) : "" });
      const left = cards.map((c) =>
        L(
          "4000 Sale of Goods",
          (c.serial || "Card not picked yet") + " · " + c.title.replace("Listing title: ", ""),
          0,
          c.sold,
        ),
      );
      if (p.ship) left.push(L(p.sAcc, "Shipping charged on " + cards.length + " orders", 0, p.ship));
      left.push(L(p.fAcc, "Final value and other fees, " + cards.length + " orders", p.fees, 0));
      if (p.label) left.push(L("5300 Shipping and Postage", cards.length + " shipping labels", p.label, 0));
      if (p.hold) left.push(L(p.hAcc, "Held: " + p.holdWhy, p.hold, 0));
      left.push(L("Business bank", "Deposit " + p.dep + " (net payout)", p.net, 0));
      const right = cards
        .map((c) =>
          L(
            "5000 Cost of Goods Sold",
            (c.serial || "?") + " · " + c.title.replace("Listing title: ", ""),
            c.cost || 0,
            0,
          ),
        )
        .concat([L("1290 Card Inventory", cards.length + " cards leave the shelf", 0, cost)]);
      const drT = p.fees + p.label + p.hold + p.net,
        crT = p.sold + p.ship;
      const checks = [
        ["Lines add up to the CSV net payout (" + m2(p.net) + ")", true],
        ["Net payout equals the bank deposit on " + p.dep, true],
        ["Payout ID not imported before", true],
        ["No card sold twice", true],
        [unsure ? "1 order needs its card picked (yellow row)" : "Every order matched to its card", !unsure],
        ["Debits equal credits in both entries", true],
      ].concat(
        p.hold
          ? [
              [
                "Hold of " + m2(p.hold) + " booked to " + p.hAcc.slice(0, 4) + ". Month end watches it until released",
                "info",
              ],
            ]
          : [],
      );
      rv = {
        bkHasPay: true,
        bkPay: {
          ref: p.ref,
          date: p.date,
          file: p.file,
          ch: p.ch,
          stats: [
            ["Payout date", p.date],
            ["Item sales", m2(p.sold)],
            ["Shipping charged", m2(p.ship)],
            ["Fees", "−" + m2(p.fees)],
            ["Labels", "−" + m2(p.label)],
          ]
            .concat(p.hold ? [["Held by eBay", "−" + m2(p.hold)]] : [])
            .concat([
              ["Net payout", m2(p.net)],
              ["Profit after card cost", unsure ? "—" : m2(p.net + p.hold - cost)],
            ])
            .map(([l, v]) => ({ l, v })),
          dep: "Bank deposit " + p.dep + " · " + m2(p.net) + " · matched",
        },
        bkSbOk: !!(b.sbOk || {})[p.id],
        bkSbOkBox: (b.sbOk || {})[p.id] ? "☑" : "☐",
        bkSbToggle: () => set({ sbOk: Object.assign({}, b.sbOk, { [p.id]: !(b.sbOk || {})[p.id] }) }),
        bkSbSum:
          "Sabo matched " +
          cards.filter((c) => c.serial && !c.picked).length +
          " of " +
          cards.length +
          " cards by item code" +
          (unsure ? ", and needs you to pick 1" : cards.some((c) => c.picked) ? ", 1 picked by you" : "") +
          ". It filled every amount, both journals and the card costs, and found the bank deposit on " +
          p.dep +
          ".",
        bkRows: rows,
        bkLeft: left,
        bkRight: right,
        bkLeftT: m2(drT),
        bkLeftC: m2(crT),
        bkRightT: m2(cost),
        bkUnsure: unsure,
        bkChecks: checks.map(([t, ok]) => ({
          t,
          i: ok === "info" ? "ℹ" : ok ? "✓" : "!",
          c: ok === "info" ? "var(--link)" : ok ? "#15803d" : "#b45309",
        })),
        bkPickOpts: (p.pick || []).map(([sn, t, c, why]) => ({
          l: sn + " · " + t,
          s: why + " · cost " + m2(c),
          style:
            "text-align: left; border: 1px solid " +
            (fix === sn ? "#13795b" : "#d9b84a") +
            "; background: " +
            (fix === sn ? "#e7f8ee" : "#fff") +
            "; color: #1b1f2a; border-radius: 4px; padding: 6px 10px; cursor: pointer; font: 500 13px Inter",
          go: () => set({ fix: Object.assign({}, b.fix, { [p.id]: sn }) }),
        })),
        bkApproveLabel: isJ ? "Approve: post both and reconcile" : "Only Jesse approves",
        bkApprove: () => {
          if (!isJ) return onlyJ();
          if (unsure) return this.say("Pick the card on the yellow row first.");
          if (!(b.sbOk || {})[p.id]) return this.say('Tick "I reviewed what Sabo filled" first.');
          const done = Object.assign({}, b.done, { [p.id]: true });
          const nx = wait.find((x) => x.id !== p.id);
          set({
            done,
            cur: nx ? nx.id : null,
            appr: [
              { ref: p.ref, n: cards.length, net: m2(p.net), profit: m2(p.net + p.hold - cost), when: "Just now" },
            ].concat(b.appr),
          });
          this.log(
            "Bookkeeping",
            "Approved " + p.ref + ": " + cards.length + " sales and COGS posted, deposit reconciled",
          );
          this.say(p.ref + " posted. " + cards.length + " cards marked Sold, deposit reconciled.");
        },
        bkReject: () => {
          this.say("Rejected. Nothing posted. The file waits on the review list.");
          this.log("Bookkeeping", "Rejected " + p.ref + " for another look");
        },
      };
    }
    // ---------- feeds and "What is this?" ----------
    const EV = [
      ["ebay", "eBay payout", "B2", "Sale, fees, labels, holds and COGS per card"],
      ["whatnot", "Whatnot payout", "B3", "Same with Whatnot accounts, COGS per card"],
      ["showsell", "Card show: selling", "B4 B", "Cash summary, app payments, 6% tax, COGS, cash deposit"],
      ["direct", "Direct sale (DM)", "B4 A", "Sale, shipping, tax, fee, COGS"],
      ["purchase", "Card purchase", "B1 A", "Cards to 1290, shipping 5300, tax 6391"],
      ["showbuy", "Card show: buying cash", "B1 C", "Cash out, buys, cash back to the bank"],
      ["trade", "Trade-in", "B1 D", "Cards out and in, cash, COGS"],
      ["grading", "Grading", "B1 E", "Fees added to each card's cost"],
      ["refund", "Refund, return, chargeback", "B5", "Reverses sale and tax, cost back if returned"],
      ["expense", "Expense or subscription", "B6 A", "Pick the category, receipt attached"],
      ["partner", "Partner money or mileage payback", "B6 B C", "Contribution, draw, or paying back 2220"],
      ["transfer", "Transfer between our accounts", "B7 C", "Never income. Matched on both sides"],
      ["other", "Other income", "B6 D", "YouTube 4200 or interest 7000"],
      ["unsure", "Not sure yet", "B0", "9000 Clearing with a note, on the list"],
      ["manual", "Manual journal (Jesse only)", "B11 A2", "Free debits and credits, with a reason"],
    ];
    const DET = {
      expense: [
        "Shipping supplies (sleeves, top loaders)",
        "Subscription (6110)",
        "Booth and table fees (6160)",
        "Shipping and postage (5300)",
        "Bank fees (6030)",
      ],
      transfer: [
        "Business bank → Venmo business",
        "PayPal → Business bank",
        "Venmo business → Business bank",
        "Cash-on-Hand 1280 → Business bank",
      ],
      showsell: ["Sag Card Show 3, Dec 14: cash counted $240.00", "Flint Card Show, Nov 23"],
      partner: ["Jesse: contribution", "Lucas: contribution", "Jaren: contribution", "Draw", "Mileage payback (2220)"],
      purchase: ["Draft purchase from Lucas, Dec 14", "Start a new purchase"],
      other: ["YouTube (4200)", "Interest (7000)"],
      showbuy: ["Sag Card Show 3, Dec 14"],
      refund: ["Pick the sale from the list"],
      grading: ["PSA submission, Dec 2"],
      direct: ["Pick the invoice"],
      trade: ["Pick the trade"],
      ebay: ["Pick the payout"],
      whatnot: ["Pick the payout"],
      unsure: ["Add a note for month end"],
      manual: ["Write the debits and credits"],
    };
    const FILL = {
      transfer: "Debit Venmo business, credit Business bank. Never income or expense.",
      showsell:
        "Deposit of show cash: debit Business bank, credit 1280 Cash-on-Hand. The show sales, 6% tax and COGS were posted when the show closed.",
      expense: "Debit the expense account, credit Business bank. Receipt attached from Uploads if one matches.",
      unsure: "Debit or credit 9000 Clearing. Stays on the review list until month end.",
    };
    const wl = lines.find((l) => l.id === b.what),
      ev = EV.find((e) => e[0] === b.ev);
    const RULES = [
      ["USPS", "Shipping and postage (5300)", "Jesse, Oct 3"],
      ["XERO US INV", "Subscriptions (6110) until Xero is cancelled", "Jesse, Sep 1"],
      ["EBAY COM PAYMENTS P…", "eBay payout by payout ID", "Built in"],
    ].concat(b.rules);
    const fv = {
      bkFeedRows: lines.map((l) => {
        const st = lst(l);
        return {
          sabo: st === "sug" || st === "waitpay",
          isNewFeed: !!l.onlyFeed,
          date: l.date,
          text: l.text,
          amt: m2(l.amt),
          ac: l.amt < 0 ? "#d7263d" : "#15803d",
          st: {
            rec: "Reconciled",
            waitpay: "Match: " + (P[l.pay] || {}).ref,
            sug: "Match: " + l.sug,
            open: "No match found",
            clear: "In 9000 Clearing",
            draft: "Draft, waiting for Jesse",
          }[st],
          how:
            st === "rec" || st === "clear" || st === "draft"
              ? ""
              : l.how || (st === "open" ? "The app will not guess." : ""),
          sc: {
            rec: "#13795b",
            waitpay: "var(--text)",
            sug: "var(--text)",
            open: "var(--muted2)",
            clear: "#9a5b00",
            draft: "var(--muted)",
          }[st],
          confirm: st === "sug",
          whatBtn: st === "open" || st === "clear",
          payBtn: st === "waitpay",
          on: b.what === l.id ? "var(--sel)" : "var(--card)",
          tM: st === "open" || st === "clear" ? "recT" : "recT recTOn",
          tC: st === "open" || st === "clear" ? "recT recTOn" : "recT",
          spent: l.amt < 0 ? m2(-l.amt).slice(1) : "",
          recv: l.amt > 0 ? m2(l.amt).slice(1) : "",
          isRec: st === "rec",
          op: st === "rec" ? "0.55" : "1",
          mbg: {
            rec: "rgba(19,121,91,.08)",
            waitpay: "rgba(27,106,201,.07)",
            sug: "rgba(27,106,201,.07)",
            open: "var(--soft)",
            clear: "rgba(240,180,0,.12)",
            draft: "var(--soft)",
          }[st],
          doConfirm: () => {
            if (!isJ) return onlyJ();
            set({ lines: Object.assign({}, b.lines, { [l.id]: "rec" }) });
            this.log("Bookkeeping", "Reconciled bank line " + l.text + " " + m2(l.amt));
          },
          doWhat: () => {
            set({ what: l.id, ev: l.guess || null, det: 0, memo: "" });
            setTimeout(() => {
              const el = document.querySelector(".bkWhatPanel");
              if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 80);
          },
          doPay: go("review", { cur: l.pay }),
        };
      }),
      bkSugCount: lines.filter((l) => lst(l) === "sug").length,
      bkApproveAll: () => {
        if (!isJ) return onlyJ();
        const o = Object.assign({}, b.lines);
        let n = 0;
        lines.forEach((l) => {
          if (lst(l) === "sug") {
            o[l.id] = "rec";
            n++;
          }
        });
        set({ lines: o });
        this.say(n ? n + " matched lines reconciled. Only the leftovers need a look." : "Nothing matched is waiting.");
        if (n) this.log("Bookkeeping", "Approved all matched: " + n + " bank lines reconciled");
      },
      bkStmt: m2(3412.55),
      bkBooks: m2(3412.55 - unrec.reduce((a, l) => a + l.amt, 0)),
      bkDiff: m2(unrec.reduce((a, l) => a + l.amt, 0)),
      bkDiffOk: unrec.length === 0,
      bkDiffC: unrec.length ? "#b45309" : "#15803d",
      bkUnrecN: unrec.length,
      bkWhat: !!wl,
      bkWl: wl ? { date: wl.date, text: wl.text, amt: m2(wl.amt) } : {},
      bkEvs: EV.map(([k, l, fc, sub]) => ({
        l,
        fc,
        sub,
        likely: wl && wl.guess === k,
        style:
          "text-align: left; border-radius: 4px; padding: 8px; cursor: pointer; min-height: 56px; border: 1px solid " +
          (b.ev === k ? "#1b6ac9" : "var(--line2)") +
          "; box-shadow: " +
          (b.ev === k ? "inset 0 0 0 1px #1b6ac9" : "none") +
          "; background: " +
          (b.ev === k ? "var(--sel)" : "var(--card)") +
          "; color: var(--text)",
        go: () => set({ ev: k, det: 0 }),
      })),
      bkEvOn: !!ev,
      bkEv: ev ? { l: ev[1], fc: ev[2], fill: FILL[ev[0]] || ev[3] + ". Filled in from the bank line." } : {},
      bkDets: ev
        ? (DET[ev[0]] || []).map((d, i) => ({
            l: d,
            style:
              "border-radius: 4px; padding: 5px 10px; cursor: pointer; font: 500 12px Inter; border: 1px solid " +
              (b.det === i ? "var(--ink)" : "var(--line2)") +
              "; background: " +
              (b.det === i ? "var(--ink)" : "var(--card)") +
              "; color: " +
              (b.det === i ? "var(--page)" : "var(--text)"),
            go: () => set({ det: i }),
          }))
        : [],
      bkRule: b.rule,
      bkToggleRule: () => set({ rule: !b.rule }),
      bkMemo: b.memo,
      bkSetMemo: (e) => set({ memo: e.target.value }),
      bkWhatClose: () => set({ what: null, ev: null }),
      bkEvApproveLabel:
        ev && ev[0] === "unsure" ? "Send to 9000 Clearing" : isJ ? "Approve and reconcile" : "Save as draft for Jesse",
      bkEvApprove: () => {
        if (!ev) return;
        if (ev[0] === "manual" && !isJ) return onlyJ();
        const stt = ev[0] === "unsure" ? "clear" : isJ ? "rec" : "draft";
        const det = (DET[ev[0]] || [])[b.det] || "";
        const rules =
          b.rule && ev[0] !== "unsure" && ev[0] !== "manual"
            ? b.rules.concat([[wl.text, ev[1] + (det ? ": " + det : ""), s.me + ", just now"]])
            : b.rules;
        set({ lines: Object.assign({}, b.lines, { [wl.id]: stt }), what: null, ev: null, rules });
        this.log(
          "Bookkeeping",
          (stt === "rec" ? "Reconciled " : stt === "clear" ? "Sent to 9000 Clearing: " : "Draft saved for Jesse: ") +
            wl.text +
            " " +
            m2(wl.amt) +
            " as " +
            ev[1],
        );
        this.say(
          stt === "rec"
            ? "Posted and reconciled." +
                (rules !== b.rules ? ' Next "' + wl.text + '" line will be suggested the same way.' : "")
            : stt === "clear"
              ? "In 9000 Clearing. It stays on the list until month end."
              : "Saved as a draft. Jesse approves it.",
        );
      },
      bkRules: RULES.map(([t, a, w]) => ({ t, a, w })),
    };
    // ---------- month end ----------
    const ME = [
      [
        "Feeds in",
        "Every account imported to Dec 31",
        "warn",
        "Bank, PayPal and Venmo are in through Dec 19. Upload Dec 20 to 31 after New Year.",
      ],
      [
        "All matched",
        unrec.length + " bank lines not reconciled · " + clearing.length + " in 9000 Clearing",
        unrec.length ? "warn" : "ok",
        "Open bank feeds",
      ],
      [
        "Payouts",
        wait.length + " payouts waiting for approval",
        wait.length ? "warn" : "ok",
        "Every payout requested is booked and matched",
      ],
      ["Inventory", "1290 Card Inventory $4,812.40 = 412 unsold cards on the shelf", "ok", "Checked card by card"],
      [
        "Cash and holds",
        "1280 matches the counted cash · " +
          (b.up >= 1 && !b.done.p3
            ? "6045 holds $24.99 on one open case"
            : b.up >= 1
              ? "6045 holds $24.99 on one open case (CL-000377)"
              : "6045 and 6046 are at zero"),
        b.up >= 1 ? "warn" : "ok",
        "Holds go back to zero when the case closes",
      ],
      ["Tax and partners", "2230 Sales Tax $38.40 not yet paid · mileage posted · 2220 paid", "ok", ""],
      ["Look at the month", "Profit and Loss by channel vs November", "ok", ""],
    ];
    const meOk = ME.every((x) => x[2] === "ok");
    const mv = {
      bkMe: ME.map(([t, s2, st, h], i) => ({
        t,
        s: s2,
        h,
        i: st === "ok" ? "✓" : "!",
        c: st === "ok" ? "#15803d" : "#b45309",
        bg: st === "ok" ? "#e7f8ee" : "#fff3c4",
        btn: i === 1 ? "Open feeds" : i === 2 ? "Review payouts" : i === 6 ? "Open the P&L" : "",
        hasBtn: i === 1 || i === 2 || i === 6,
        go: i === 1 ? go("feeds") : i === 2 ? go("review") : go("reports", { rep: "pl", per: "month" }),
      })),
      bkLock: () => {
        if (!isJ) return onlyJ();
        if (!meOk) return this.say("December can lock once every check is green.");
      },
      bkLockLabel: meOk
        ? "Lock December"
        : "Lock December (" + ME.filter((x) => x[2] !== "ok").length + " checks to go)",
      bkLockCls: meOk ? "btn" : "btn2",
    };
    // ---------- reports ----------
    const REP = [
      [
        "Money",
        [
          ["pl", "Profit and Loss"],
          ["bs", "Balance Sheet"],
          ["tb", "Trial Balance"],
          ["at", "Account Transactions"],
          ["jr", "Journal Report"],
          ["cf", "Cash flow"],
        ],
      ],
      [
        "Cards and sales",
        [
          ["cogs", "COGS by card and payout"],
          ["inv", "Inventory value (= 1290)"],
          ["fees", "Channel and fee report"],
          ["show", "Show report"],
        ],
      ],
      [
        "Tax and partners",
        [
          ["tax", "Sales tax by quarter"],
          ["cap", "Partner capital"],
          ["mile", "Mileage log (opens Operations)"],
          ["rec", "Bank reconciliation"],
        ],
      ],
    ];
    const PER = {
        month: [0.14, "December 2026", "November 2026"],
        quarter: [0.37, "Oct to Dec 2026", "Jul to Sep 2026"],
        year: [1, "Mar 1 to Dec 31, 2026 (first year)", "No prior year"],
      },
      sc = PER[b.per][0];
    const PL = [
      [
        "Income",
        [
          ["4000", "Sale of Goods", 9842.1],
          ["4110", "eBay Shipping Income", 612.0],
          ["4111", "Whatnot Shipping Income", 188.4],
          ["4200", "Other Revenues (YouTube)", 42.18],
        ],
      ],
      [
        "Cost of goods sold",
        [
          ["5000", "Cost of Goods Sold", 4410.25],
          ["5300", "Shipping and Postage", 702.3],
        ],
      ],
      [
        "Expenses",
        [
          ["6041", "eBay Fees", 1338.5],
          ["6042", "Whatnot Fees", 402.1],
          ["6110", "Subscriptions", 290.0],
          ["6160", "Licenses and Fees (show tables)", 360.0],
          ["6440", "Vehicle Expense (mileage)", 386.4],
          ["6030", "Bank Fees", 12.0],
        ],
      ],
    ];
    const tot = (g) => g[1].reduce((a, r) => a + r[2] * sc, 0),
      inc = tot(PL[0]),
      cg = tot(PL[1]),
      ex = tot(PL[2]);
    const cmpV = (v) => (b.per === "year" ? "—" : m2(v * 0.88));
    const repRows = [];
    if (b.rep === "pl") {
      PL.forEach((g, gi) => {
        repRows.push({ k: g[0], v: "", c: "", head: true, bold: true });
        g[1].forEach(([code, n, v]) => {
          repRows.push({
            k: code + " " + n,
            v: m2(v * sc),
            c: cmpV(v * sc),
            click: true,
            on: b.drill === code,
            go: () => set({ drill: b.drill === code ? null : code }),
            drill:
              b.drill === code
                ? [
                    ["Dec 18", "eBay Payout MOCK-1218", "eBay", m2(v * sc * 0.11)],
                    ["Dec 14", "Whatnot Payout MOCK-1214", "Whatnot", m2(v * sc * 0.06)],
                    ["Dec 9", "Sag Card Show 3 summary", "In person", m2(v * sc * 0.04)],
                  ].map(([d, r, ct, a]) => ({ d, r, ct, a }))
                : [],
          });
        });
        repRows.push({ k: "Total " + g[0].toLowerCase(), v: m2(tot(g)), c: cmpV(tot(g)), bold: true });
        if (gi === 1) repRows.push({ k: "Gross profit", v: m2(inc - cg), c: cmpV(inc - cg), bold: true, big: true });
      });
      repRows.push({ k: "Net profit", v: m2(inc - cg - ex), c: cmpV(inc - cg - ex), bold: true, big: true });
    } else if (b.rep === "bs")
      [
        ["Assets", "", 1],
        ["Business bank", 3412.55],
        ["PayPal", 0],
        ["Venmo business", 0],
        ["1280 Cash-on-Hand", 85.0],
        ["1290 Card Inventory", 4812.4],
        ["1510 Computer Equipment", 649.99],
        ["Total assets", 8959.94, 1],
        ["Liabilities and capital", "", 1],
        ["2230 Sales Tax", 38.4],
        ["2220 Due to Member", 0],
        ["3100 Capital Account Jesse", 2973.85],
        ["3110 Capital Account Lucas", 2973.85],
        ["3120 Capital Account Jaren", 2973.84],
        ["Total liabilities and capital", 8959.94, 1],
      ].forEach(([k, v, bo]) => repRows.push({ k, v: v === "" ? "" : m2(v), c: "", bold: !!bo, head: v === "" }));
    else if (b.rep === "cogs")
      [
        ["CL-000502 Prizm Wembanyama Silver", "Dec 18 · eBay Payout MOCK-1218", 22.0],
        ["CL-000431 Finest Cooper Flagg RC", "Dec 18 · eBay Payout MOCK-1218", 4.1],
        ["CL-000340 UD Connor Bedard YG", "Dec 14 · Whatnot Payout MOCK-1214", 9.5],
        ["CL-000301 Bowman Jackson Holliday", "Dec 14 · Whatnot Payout MOCK-1214", 6.0],
        ["CL-000322 Prizm CJ Stroud RC", "Dec 14 · Whatnot Payout MOCK-1214", 3.8],
      ].forEach(([k, c, v]) => repRows.push({ k: k + " · " + c, v: m2(v), c: "" }));
    else if (b.rep === "cap")
      ["Jesse", "Lucas", "Jaren"].forEach((n) => {
        repRows.push({ k: n, v: "", c: "", head: true, bold: true });
        [
          ["Opening capital (Mar 1)", 1500],
          ["Contributions: cash, cards, equipment", 420],
          ["One-third share of profit", (inc - cg - ex) / 3],
          ["Draws", -120],
        ].forEach(([k, v]) => repRows.push({ k: "   " + k, v: m2(v), c: "" }));
      });
    const repName = [].concat(...REP.map((g) => g[1])).find((r) => r[0] === b.rep)[1];
    const rv2 = {
      bkRepGroups: REP.map(([g, list]) => ({
        g,
        list: list.map(([k, l]) => ({
          l,
          cls: b.rep === k ? "acctRepLink acctRepOn" : "acctRepLink",
          go:
            k === "mile"
              ? () => this.setState({ screen: "ops", ops: Object.assign({}, this.state.ops, { tab: "miles" }) })
              : () => set({ rep: k, drill: null }),
        })),
      })),
      bkRepName: repName,
      bkRepPer: PER[b.per][1],
      bkRepCmpName: b.cmp ? PER[b.per][2] : "",
      bkCmp: b.cmp,
      bkRows2: repRows.map((r) => ({
        k: r.k,
        v: r.v,
        c: r.c,
        click: !!r.click,
        plain: !r.click,
        go: r.go || (() => {}),
        drill: r.drill || [],
        bold: r.bold ? "700" : "400",
        fs: "13px",
        ind: r.head || (r.bold && !r.click) ? "10px" : "26px",
        tb: r.big
          ? "border-top: 1px solid var(--text); border-bottom: 3px double var(--text);"
          : r.bold && !r.head
            ? "border-top: 1px solid var(--text);"
            : r.head
              ? "padding-top: 14px;"
              : "",
      })),
      bkRepHas: repRows.length > 0,
      bkRepNone: repRows.length === 0,
      bkPers: [
        ["month", "This month"],
        ["quarter", "This quarter"],
        ["year", "This year"],
      ].map(([k, l]) => ({ l, cls: b.per === k ? "btn" : "btn2", go: () => set({ per: k, drill: null }) })),
      bkCmpLabel: b.cmp ? "Comparing ✓" : "Compare to last period",
      bkToggleCmp: () => set({ cmp: !b.cmp }),
      bkExport: () => this.say("Mockup: " + repName + " would download as Excel, PDF and CSV in Xero's layout."),
    };
    // ---------- Journal Report and Account Transactions (Xero layouts) ----------
    // BACKEND: GET /reports/journal?from&to&q -> journal_entries with lines, newest first. Imported Xero journals keep their Xero Journal ID and are locked.
    const J = [
      [
        233,
        "Dec 15",
        "eBay Payout MOCK-1215",
        [
          ["", "Business bank", 41.03, 0],
          ["4000", "Sale of Goods", 0, 38.0],
          ["4110", "eBay Shipping Income", 0, 6.5],
          ["6041", "eBay Selling Fees", 3.47, 0],
        ],
      ],
      [
        232,
        "Dec 15",
        "COGS - eBay payout MOCK-1215 - Manual",
        [
          ["5000", "Cost of Goods Sold", 12.0, 0],
          ["1290", "Card Inventory", 0, 12.0],
        ],
      ],
      [
        231,
        "Dec 10",
        "Curveball Card Store",
        [
          ["1290", "Card Inventory", 60.0, 0],
          ["6391", "Taxes - Sales Tax Paid on Purchase", 3.6, 0],
          ["", "Business bank", 0, 63.6],
        ],
      ],
      [
        230,
        "Dec 8",
        "Xero",
        [
          ["6110", "Dues and Subscriptions", 29.0, 0],
          ["", "Business bank", 0, 29.0],
        ],
      ],
      [
        229,
        "Dec 5",
        "Reversed: eBay - Reversal of ID 214",
        [
          ["4000", "Sale of Goods", 9.99, 0],
          ["", "Business bank", 0, 8.2],
          ["6041", "eBay Selling Fees", 0, 1.79],
        ],
      ],
    ].map(([id, d, t, ls]) => ({
      id,
      d,
      t,
      ls,
      by: "Jesse (Xero)",
      src: b.xiDone ? "Imported from Xero · locked" : "Xero journal",
    }));
    const NJ = [];
    let nid = 234;
    D.pays.forEach((x) => {
      if (!b.done[x.id]) return;
      NJ.unshift({
        id: nid++,
        d: "Dec 21",
        t: x.ref,
        by: "Jesse",
        src: "Posted in CARDLOT",
        ls: [
          ["", "Business bank", x.net, 0],
          ["4000", "Sale of Goods", 0, x.sold],
        ]
          .concat(x.ship ? [[x.sAcc.slice(0, 4), x.sAcc.slice(5), 0, x.ship]] : [])
          .concat([[x.fAcc.slice(0, 4), x.fAcc.slice(5), x.fees, 0]])
          .concat(x.label ? [["5300", "Shipping and Postage", x.label, 0]] : [])
          .concat(x.hold ? [[x.hAcc.slice(0, 4), x.hAcc.slice(5), x.hold, 0]] : []),
      });
      const pk = x.pick ? x.pick.find((q) => q[0] === b.fix[x.id]) : null,
        cst = Math.round(x.cards.reduce((t, q) => t + (q.cost != null ? q.cost : pk ? pk[2] : 0), 0) * 100) / 100;
      NJ.unshift({
        id: nid++,
        d: "Dec 21",
        t: "COGS - " + x.ref,
        by: "Jesse",
        src: "Posted in CARDLOT",
        ls: [
          ["5000", "Cost of Goods Sold", cst, 0],
          ["1290", "Card Inventory", 0, cst],
        ],
      });
    });
    const jq = (b.jq || "").toLowerCase();
    const jrRows = [];
    NJ.concat(J)
      .filter((j) => !jq || (j.t + " " + j.ls.map((l) => l[1]).join(" ")).toLowerCase().indexOf(jq) >= 0)
      .forEach((j) => {
        jrRows.push({
          k: "ID " + j.id + " · " + j.t,
          v: "",
          c: "",
          d: "",
          head: true,
          bold: true,
          sub: j.d + ", 2026 · " + j.src + " · posted by " + j.by,
        });
        let dt = 0,
          ct = 0;
        j.ls.forEach(([code, n, dr, cr]) => {
          dt += +dr || 0;
          ct += +cr || 0;
          jrRows.push({
            k: (code ? code + "  " : "") + n,
            v: dr === "cards" ? "card cost" : dr ? m2(dr) : "",
            c: cr === "cards" ? "card cost" : cr ? m2(cr) : "",
            d: "",
          });
        });
        jrRows.push({ k: "Total", v: dt ? m2(dt) : "", c: ct ? m2(ct) : "", d: "", bold: true });
      });
    // BACKEND: GET /reports/account-transactions?account&from&to -> opening balance, lines (date, contact, description, reference, debit, credit), running balance.
    const ATA = {
      1290: [
        ["Opening balance", "", 0, 0],
        ["Dec 5", "Sag Card Show 3 · buys", 120.0, 0],
        ["Dec 10", "Curveball Card Store · cards", 60.0, 0],
        ["Dec 14", "COGS - Whatnot payout MOCK-1214", 0, 20.4],
        ["Dec 15", "COGS - eBay payout MOCK-1215", 0, 12.0],
      ],
      6041: [
        ["Opening balance", "", 1290.1, 0],
        ["Dec 5", "Reversed: eBay - Reversal of ID 214", 0, 1.79],
        ["Dec 15", "eBay Payout MOCK-1215", 3.47, 0],
      ],
      bank: [
        ["Opening balance", "", 3300.0, 0],
        ["Dec 5", "Reversed: eBay - Reversal of ID 214", 0, 8.2],
        ["Dec 8", "Xero", 0, 29.0],
        ["Dec 10", "Curveball Card Store", 0, 63.6],
        ["Dec 15", "eBay Payout MOCK-1215", 41.03, 0],
      ],
    };
    const atk = b.atAcc || "1290";
    let run = atk === "1290" ? 4697.2 : 0;
    const atRows = [];
    ATA[atk].forEach(([d, t, dr, cr], i) => {
      if (i === 0) {
        run = dr || run;
        atRows.push({ k: "Opening balance", v: "", c: "", d: m2(run), bold: true });
        return;
      }
      run += dr - cr;
      atRows.push({ k: d + " · " + t, v: dr ? m2(dr) : "", c: cr ? m2(cr) : "", d: m2(run) });
    });
    atRows.push({ k: "Closing balance", v: "", c: "", d: m2(run), bold: true });
    const jrMode = b.rep === "jr",
      atMode = b.rep === "at";
    const xr = {
      bkJrMode: jrMode,
      bkAtMode: atMode,
      bkJq: b.jq || "",
      bkSetJq: (e) => set({ jq: e.target.value }),
      bkAtAccs: [
        ["1290", "1290 Card Inventory"],
        ["6041", "6041 eBay Selling Fees"],
        ["bank", "Business bank"],
      ].map(([k, l]) => ({ l, cls: atk === k ? "btn" : "btn2", go: () => set({ atAcc: k }) })),
      bkColA: jrMode || atMode ? "Debit" : PER[b.per][1],
      bkColB: jrMode || atMode ? "Credit" : PER[b.per][2],
      bkShowB: jrMode || atMode || b.cmp,
      bkShowD: atMode,
      bkColD: "Running balance",
    };
    // ---------- Journal Report and Account Transactions: real Xero data, Xero columns ----------
    const MNS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      fd = (x) => (x && x.length >= 10 ? +x.slice(8, 10) + " " + MNS[+x.slice(5, 7) - 1] + " " + x.slice(0, 4) : x);
    const mz = (v) => (v ? m2(v).replace("$", "") : "");
    const NJR = [];
    let nid2 = 234;
    D.pays.forEach((x) => {
      if (!b.done[x.id]) return;
      const pk = x.pick ? x.pick.find((q2) => q2[0] === b.fix[x.id]) : null,
        cst = Math.round(x.cards.reduce((t, q2) => t + (q2.cost != null ? q2.cost : pk ? pk[2] : 0), 0) * 100) / 100;
      NJR.unshift([
        nid2++,
        "2026-12-21",
        x.ref + " (posted in CARDLOT)",
        "2026-12-21",
        s.me,
        [
          ["", "JLJCARDLOT LLC", x.net, 0],
          ["4000", "Sale of Goods", 0, x.sold],
        ]
          .concat(x.ship ? [[x.sAcc.slice(0, 4), x.sAcc.slice(5), 0, x.ship]] : [])
          .concat([[x.fAcc.slice(0, 4), x.fAcc.slice(5), x.fees, 0]])
          .concat(x.label ? [["5300", "Shipping & Postage Expense", x.label, 0]] : [])
          .concat(x.hold ? [[x.hAcc.slice(0, 4), x.hAcc.slice(5), x.hold, 0]] : []),
      ]);
      NJR.unshift([
        nid2++,
        "2026-12-21",
        "COGS - " + x.ref + " (posted in CARDLOT)",
        "2026-12-21",
        s.me,
        [
          ["5000", "Cost of Goods Sold", cst, 0],
          ["1290", "Card Inventory", 0, cst],
        ],
      ]);
    });
    const jq2 = (b.jq || "").toLowerCase(),
      jAll = NJR.concat(XJR).filter(
        (j) =>
          !jq2 ||
          (j[0] + " " + j[2] + " " + j[5].map((l) => l[0] + " " + l[1]).join(" ")).toLowerCase().indexOf(jq2) >= 0,
      );
    const PG = 20,
      jPages = Math.max(1, Math.ceil(jAll.length / PG)),
      jPage = Math.min(b.jPage || 0, jPages - 1);
    const jView = jAll.slice(jPage * PG, jPage * PG + PG).map((j) => {
      const dt = j[5].reduce((t, l) => t + l[2], 0),
        ct = j[5].reduce((t, l) => t + l[3], 0);
      return {
        head: "ID " + j[0] + " " + j[2],
        rev: /^Reversed/.test(j[2]),
        lines: j[5].map((l) => ({
          d: fd(j[1]),
          code: l[0],
          acc: l[1],
          dr: mz(l[2]),
          cr: mz(l[3]),
          pd: fd(j[3]),
          by: j[4],
        })),
        dt: mz(dt),
        ct: mz(ct),
      };
    });
    const atI = Math.min(b.atI || 0, XAT.length - 1),
      at = XAT[atI];
    let runB = at.o;
    const atView = at.r.map((r) => {
      runB = Math.round((runB + r[4] - r[5]) * 100) / 100;
      return {
        d: fd(r[0]),
        ct: r[1],
        ds: r[2],
        rf: r[3],
        dr: mz(r[4]),
        cr: mz(r[5]),
        bal: runB < 0 ? "(" + mz(-runB) + ")" : mz(runB) || "0.00",
        rel: r[6],
      };
    });
    const xr2 = {
      bkJrList: jView,
      bkJrInfo: jAll.length
        ? "Journals " + (jPage * PG + 1) + " to " + Math.min(jAll.length, jPage * PG + PG) + " of " + jAll.length
        : "No journals match",
      bkJrPrev: () => set({ jPage: Math.max(0, jPage - 1) }),
      bkJrNext: () => set({ jPage: Math.min(jPages - 1, jPage + 1) }),
      bkSetJq: (e) => set({ jq: e.target.value, jPage: 0 }),
      bkAtName: at.n,
      bkAtOpen: fd("2026-03-01"),
      bkAtOpenBal: mz(at.o) || "0.00",
      bkAtRows: atView,
      bkAtClose: atView.length ? atView[atView.length - 1].bal : "0.00",
      bkAtTotDr: mz(at.r.reduce((t, r) => t + r[4], 0)),
      bkAtTotCr: mz(at.r.reduce((t, r) => t + r[5], 0)),
      bkAtDropOpen: !!b.atDrop,
      bkAtToggle: () => set({ atDrop: !b.atDrop }),
      bkAtAccList: XAT.map((a, i) => ({ l: a.n + " (" + a.r.length + ")", go: () => set({ atI: i, atDrop: false }) })),
    };
    // ---------- Live bank feed (like Xero's bank feeds) ----------
    // BACKEND (B7 A "Later: live connection"): use a bank-data aggregator, for example Plaid (check that Independent Bank is listed in its institution search first).
    //  1. Connect: front end opens Plaid Link (link_token from POST /link/token/create, products ['transactions']). Jesse signs in on the bank's own page;
    //     the app never sees the password. Link returns public_token -> server POST /item/public_token/exchange -> access_token, stored encrypted, server side only.
    //     Store only the account name and Plaid's last-4 mask for display. Never store full account or routing numbers.
    //  2. Sync: POST /transactions/sync with a saved cursor; apply added / modified / removed. Pending lines are shown greyed and never reconciled until posted.
    //  3. Automatic: Plaid sends webhook SYNC_UPDATES_AVAILABLE -> run step 2 -> new lines land in Reconcile, already run through the match rules (B7 B).
    //     Also run a nightly sync as a safety net. ITEM_LOGIN_REQUIRED / error webhooks -> dashboard shows "Reconnect bank feed".
    //  4. Dedup against CSV imports (CSV stays as the fallback and for history before the connection): same account + date (±1 day) + amount + normalised description,
    //     keep the earlier line and link the other. Never book a line twice (B0).
    //  5. History: on first connect pull back to Mar 1, 2026 where the bank allows; older gaps come from the bank's CSV statements.
    //  Cost: the aggregator charges per connected account; confirm current pricing before go-live.
    const FST = ["Connect your bank", "Find your bank", "Sign in at your bank", "Pick the account"];
    const bv = {
      bkFeedOn: !!b.feedOn,
      bkFeedOff: !b.feedOn,
      bkFeedModal: b.feedStep > 0,
      bkFeedStep: FST[b.feedStep] || "",
      bkFs1: b.feedStep === 1,
      bkFs2: b.feedStep === 2,
      bkFs3: b.feedStep === 3,
      bkFeedStart: () => {
        if (!isJ) return onlyJ();
        set({ feedStep: 1 });
      },
      bkFeedNext: () => set({ feedStep: b.feedStep + 1 }),
      bkFeedCancel: () => set({ feedStep: 0 }),
      bkFeedDone: () => {
        set({ feedStep: 0, feedOn: true, tab: "feeds" });
        this.log("Bookkeeping", "Connected live bank feed: Independent Bank, Business checking");
        this.say("Bank feed connected. 2 new transactions came in and are ready to reconcile.");
      },
      bkFeedRefresh: () => this.say("Checked the bank just now. Nothing new since the last update."),
      bkFeedDot: b.feedOn ? "#13795b" : "#9aa3b8",
      bkFeedStatus: b.feedOn
        ? "Live bank feed · Independent Bank · Business checking · updated 2 minutes ago"
        : "No live feed yet · statements uploaded as CSV",
    };
    // ---------- Import from Xero ----------
    // BACKEND (B11 E): POST /import/xero (multipart). Parser notes (checked against the real exports):
    //  Journal Report .xlsx: rows 1-3 = title, company, 'For the period ...'; row 4 headers Date, Journal ID, Account Code, Account, Debit, Credit, Posted Date, Posted By.
    //   Each journal starts with a header row 'ID <n> <narration>' (narration may start 'Reversed: ... - Reversal of ID <m>'), then lines, then a 'Total' row.
    //   Bank lines have NO account code (Account = bank account name) -> map to the bank account. Dates are Excel dates. Amounts are numbers, not text.
    //  Account Transactions .xlsx: rows 1-3 titles; headers Date, Contact, Description, Reference, Gross, Debit, Credit, Running Balance, Related account.
    //   Sections start with '<code> - <name>' (bank: ' - <bank name>'), then 'Opening Balance', lines, 'Total <section>'. Running Balance cells are FORMULAS: recompute, don't read.
    //  Chart of Accounts .csv: expected Xero columns *Code, *Name, *Type, *Tax Code, Description, ... (no sample uploaded yet: confirm on the first real file).
    //  Checks before commit: every journal balances; grand debits = credits; per-account totals from Account Transactions = Journal Report; opening Trial Balance = Xero to the cent;
    //  Journal IDs not imported before. Lines on 1281 and 2000 (journals 3-7, 11-14, 20, 39, 40: entries and their reversals) go to retired accounts 1281/2000 (hidden, history only), NOT remapped, so every line still matches Xero. Commit = insert journal_entries with source='xero', xero_journal_id, status=Locked, in one transaction (all or nothing).
    const XF = [
      [
        "jr",
        "Journal Report",
        "Reports › Journal Report › Export › Excel",
        "233 journals · 966 lines · Mar 17 to Dec 15, 2026 · debits $26,637.05 = credits $26,637.05 · 28 reversals",
      ],
      [
        "at",
        "Account Transactions",
        "Reports › Account Transactions › all accounts › Export › Excel",
        "23 accounts · 772 transactions · Mar 1 to Dec 31, 2026",
      ],
      [
        "coa",
        "Chart of Accounts",
        "Accounting › Chart of accounts › Export",
        "124 accounts with code, name, type and tax code (your real export)",
      ],
      [
        "tb",
        "Trial Balance on go-live day",
        "Reports › Trial Balance › Export › Excel",
        "Opening balances to check against, to the cent",
      ],
      [
        "bank",
        "Bank statement history (CSV)",
        "Online banking › download statements as CSV, Mar 1 to today",
        "Date, Description, Comments, Check Number, Amount, Balance · lines matched to the imported journals · duplicates skipped",
      ],
    ];
    // BACKEND (bank CSV): newest line first; amounts like -$166.05 / $1,332.70 (strip $ and commas); no line ID, so dedup = date + description + amount + balance (B7 D).
    const xi = b.xi,
      xUp = (k) => () => {
        set({ xi: Object.assign({}, xi, { [k]: !xi[k] }) });
      };
    const XM = [
      ["bank", "JLJCARDLOT LLC (bank, no account code)", 138, [["Business bank", "Same bank account"]], 0],
      [
        "gone",
        "1281 Cash on Hand and 2000 Accounts Payable (deleted in Xero)",
        12,
        [
          [
            "Retired: history only, hidden from the chart",
            "Every line is part of an entry that was later reversed, so both net to $0.00",
          ],
        ],
        0,
      ],
      [
        "3150",
        "3150 Owner Contributions (archived)",
        8,
        [["Keep as archived, history only", "Never used for new entries (B9 B)"]],
        0,
      ],
      [
        "9000",
        "9000 Clearing Account",
        2,
        [["9000 Clearing Account", "2 lines still in Clearing: they go on the month-end list"]],
        0,
      ],
    ];
    const mapped = XM.every((m) => (xi.map[m[0]] != null ? xi.map[m[0]] : m[4]) != null);
    const xv = {
      bkXFiles: XF.map(([k, l, how, st]) => ({
        l,
        how,
        st: xi[k] ? st : "Not uploaded",
        up: !!xi[k],
        btn: xi[k] ? "Remove" : "Upload file",
        go: xUp(k),
        c: xi[k] ? "#13795b" : "var(--muted)",
        i: xi[k] ? "✓" : "○",
      })),
      bkXMap: XM.map(([k, l, n, opts, def]) => {
        const cur = xi.map[k] != null ? xi.map[k] : def;
        return {
          l,
          n: String(n),
          auto: def === 0,
          opts: opts.map(([o, why], i) => ({
            o,
            why,
            style:
              "border-radius: 4px; padding: 4px 8px; cursor: pointer; font: 500 12px Inter; text-align: left; border: 1px solid " +
              (cur === i ? "#1b6ac9" : "var(--line2)") +
              "; background: " +
              (cur === i ? "var(--sel)" : "var(--card)") +
              "; color: var(--text)",
            go: () => set({ xi: Object.assign({}, xi, { map: Object.assign({}, xi.map, { [k]: i }) }) }),
          })),
          need: cur == null,
        };
      }),
      bkXChecks: [
        ["Every journal balances on its own (233 of 233)", xi.jr],
        ["Debits equal credits for the whole file ($26,637.05)", xi.jr],
        ["Account Transactions totals match the Journal Report, account by account (23 of 23)", xi.jr && xi.at],
        ["28 reversed journals kept with the journal they reverse", xi.jr],
        ["Journal IDs 1 to 233 not imported before", xi.jr],
        ["Opening balances equal the Xero Trial Balance to the cent", xi.tb],
        ["Every Xero account mapped", mapped],
      ].map(([t, ok]) => ({ t, i: ok ? "✓" : "○", c: ok ? "#13795b" : "var(--muted)" })),
      bkXReady: !!(xi.jr && xi.at && xi.tb && mapped) && !b.xiDone,
      bkXDone: !!b.xiDone,
      bkXNotDone: !b.xiDone,
      bkXImport: () => {
        if (!isJ) return onlyJ();
        if (!(xi.jr && xi.at && xi.tb && mapped))
          return this.say("Upload the Journal Report, Account Transactions and Trial Balance first.");
        set({ xiDone: true });
        this.log("Bookkeeping", "Imported Xero history: 233 journals, 966 lines, locked");
        this.say("Xero history imported as locked journals. Reports now cover Mar 1 to today.");
      },
      bkXOpenJr: go("reports", { rep: "jr" }),
    };
    // ---------- Chart of accounts (Xero layout; real Xero export, 124 accounts) ----------
    // BACKEND: table accounts {code, name, type, tax_rate, description, archived}. Seeded once from the Xero Chart of Accounts CSV
    //  (*Code, *Name, *Type, *Tax Code, Description, ...). B9 B: codes and names kept as is.
    //  YTD = sum of posted journal_lines for the year (debit − credit; sign flipped for revenue, liability and equity). Values below are from the real Journal Report.
    //  GET /accounts?group&q&archived ; POST /accounts (Jesse) ; PATCH /accounts/:code ; POST /accounts/archive {codes[]} ; DELETE only when the account has no lines.
    //  Jesse's decision (Dec 21): 1281 Cash on Hand and 2000 Accounts Payable are gone: not in the active chart. Their 12 old Xero lines are all in entries that
    //  were reversed (each nets to $0.00), so the importer keeps them on retired, hidden accounts (history only).
    const COA = [
      ["", "JLJCARDLOT LLC", "Bank", "Tax Exempt (0%)", ""],
      ["", "PayPal", "Bank", "Tax Exempt (0%)", ""],
      [
        "1200",
        "Accounts Receivable",
        "Accounts Receivable",
        "Tax Exempt (0%)",
        "Sales invoices the company has issued but have not yet been paid by clients/customers.",
      ],
      [
        "1210",
        "Allowance for Doubtful Accounts",
        "Current Asset",
        "Tax Exempt (0%)",
        "A reserve for potential losses on accounts receivable that are estimated to be uncollectible.",
      ],
      [
        "1250",
        "Employee Advances",
        "Current Asset",
        "Tax Exempt (0%)",
        "Funds advanced to employees, typically to cover future expenses, which are expected to be repaid or expensed.",
      ],
      [
        "1270",
        "Due From Member",
        "Current Asset",
        "Tax Exempt (0%)",
        "Tracks amounts owed to a member that are expected to be paid within the current fiscal year.",
      ],
      ["1280", "Cash-on-Hand", "Bank", "Tax Exempt (0%)", ""],
      [
        "1290",
        "Card Inventory",
        "Current Asset",
        "Tax Exempt (0%)",
        "Tracks current inventory value of cards in possession",
      ],
      [
        "1300",
        "Prepaid Expenses",
        "Current Asset",
        "Tax Exempt (0%)",
        "Payments made in advance for goods or services to be received in the future, such as insurance or rent.",
      ],
      [
        "1310",
        "Other Receivables",
        "Current Asset",
        "Tax Exempt (0%)",
        "Amounts due to the business other than regular customer sales.",
      ],
      [
        "1500",
        "Office Equipment",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Equipment such as copiers and computers used in the operations of the business.",
      ],
      [
        "1510",
        "Computer Equipment",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Computers, servers, and related hardware necessary for business operations.",
      ],
      [
        "1520",
        "Furniture and Fixtures",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Furnishings and fixtures that are used in the business, like desks, chairs, and lighting.",
      ],
      [
        "1530",
        "Machinery and Equipment",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Heavy-duty equipment and machinery used in manufacturing or production processes.",
      ],
      ["1540", "Vehicles", "Fixed Asset", "Tax Exempt (0%)", "Automobiles and other vehicles owned by the business."],
      [
        "1550",
        "Leasehold Improvements",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Improvements made to leased property, which benefit the business.",
      ],
      [
        "1560",
        "Buildings",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Structures owned by the business used for operations, storage, or other business activities.",
      ],
      ["1570", "Land", "Fixed Asset", "Tax Exempt (0%)", "Land owned by the business."],
      [
        "1590",
        "Accumulated Depreciation",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Total amount of depreciation that has been recorded against business assets over time.",
      ],
      [
        "1600",
        "Patents and Licenses",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Legal rights or licenses owned by the business, providing competitive advantages.",
      ],
      [
        "1610",
        "Goodwill",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Value of the businesss reputation, customer relationships, and other non-physical assets.",
      ],
      [
        "1620",
        "Other Intangible Assets",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Other non-physical assets not classified under goodwill.",
      ],
      [
        "1690",
        "Accumulated Amortization",
        "Fixed Asset",
        "Tax Exempt (0%)",
        "Total amount of amortization that has been recorded against intangible assets over time.",
      ],
      [
        "1700",
        "Investment in Publicly Traded Securities",
        "Non-Current Asset",
        "Tax Exempt (0%)",
        "Investments in stocks or bonds of publicly traded companies.",
      ],
      [
        "1710",
        "Investment in Private Companies",
        "Non-Current Asset",
        "Tax Exempt (0%)",
        "Investments in privately held companies.",
      ],
      [
        "1720",
        "Other Investments",
        "Non-Current Asset",
        "Tax Exempt (0%)",
        "Other investments made by the business that dont fall into standard categories.",
      ],
      [
        "1800",
        "Other Loans Receivable",
        "Non-Current Asset",
        "Tax Exempt (0%)",
        "Loans given by the business expected to be repaid by others.",
      ],
      [
        "2000",
        "Accounts Payable",
        "Accounts Payable",
        "Tax Exempt (0%)",
        "Bills the company has received from vendors but has not yet paid.",
      ],
      [
        "2050",
        "Customer Deposits",
        "Current Liability",
        "Tax Exempt (0%)",
        "Payments received from customers as a deposit for future services or goods.",
      ],
      [
        "2100",
        "Accrued Expenses",
        "Current Liability",
        "Tax Exempt (0%)",
        "Expenses that have been incurred but not paid.",
      ],
      [
        "2110",
        "Interest Payable",
        "Current Liability",
        "Tax Exempt (0%)",
        "Interest costs that have been incurred but not paid.",
      ],
      [
        "2120",
        "Wages Payable",
        "Current Liability",
        "Tax Exempt (0%)",
        "Wages that have been earned by employees but not paid.",
      ],
      [
        "2130",
        "Payroll Liabilities",
        "Current Liability",
        "Tax Exempt (0%)",
        "Payroll-related liabilities such as taxes and withholdings.",
      ],
      ["2140", "Other Payables", "Current Liability", "Tax Exempt (0%)", "Various payables not categorized elsewhere."],
      [
        "2150",
        "Unpaid Expense Claims",
        "Unpaid Expense Claims",
        "Tax Exempt (0%)",
        "Employee expense claims not yet paid.",
      ],
      [
        "2200",
        "Unsecured Loan (Current)",
        "Current Liability",
        "Tax Exempt (0%)",
        "Short-term unsecured loans expected to be repaid within a year.",
      ],
      [
        "2210",
        "Secured Loan (Current)",
        "Current Liability",
        "Tax Exempt (0%)",
        "Outstanding balance of loans secured by collateral, due within the next year",
      ],
      [
        "2220",
        "Due to Member (Current)",
        "Current Liability",
        "Tax Exempt (0%)",
        "Amounts owed to a member that are expected to be paid within the current fiscal year.",
      ],
      [
        "2230",
        "Sales Tax",
        "Sales Tax",
        "Tax Exempt (0%)",
        "Sales tax collected from clients/customers and not yet remitted to a tax authority.",
      ],
      [
        "2500",
        "Loans Payable",
        "Non-current Liability",
        "Tax Exempt (0%)",
        "Loans that need to be repaid by the business.",
      ],
      [
        "2550",
        "Loans From Member (Noncurrent)",
        "Non-current Liability",
        "Tax Exempt (0%)",
        "Reflects the balance of loans made to the business by a member that are not due within the next 12 months.",
      ],
      [
        "2560",
        "Historical Adjustment",
        "Historical Adjustment",
        "Tax Exempt (0%)",
        "System account for certain prior period adjustments.",
      ],
      [
        "2600",
        "Other Long Term Liabilities",
        "Non-current Liability",
        "Tax Exempt (0%)",
        "Long-term liabilities not categorized under other accounts.",
      ],
      ["2610", "Rounding", "Rounding", "Tax Exempt (0%)", "System account for rounding."],
      [
        "2650",
        "Tracking Transfers",
        "Tracking",
        "Tax Exempt (0%)",
        "System account for transfers between tracking categories.",
      ],
      [
        "2900",
        "Suspense",
        "Non-current Liability",
        "Tax Exempt (0%)",
        "Temporarily holds transactions until their coding is determined",
      ],
      [
        "3000",
        "Retained Earnings",
        "Retained Earnings",
        "Tax Exempt (0%)",
        "Cumulative net earnings of the business, after dividends and/or distributions.",
      ],
      [
        "3100",
        "Capital Account - Jesse Gangler",
        "Equity",
        "Tax Exempt (0%)",
        "Contributions, earnings, and distributions for the specific member.",
      ],
      [
        "3110",
        "Capital Account - Lucas Shook",
        "Equity",
        "Tax Exempt (0%)",
        "Contributions, earnings, and distributions for the specific member.",
      ],
      [
        "3120",
        "Capital Account - Jaren Sposato",
        "Equity",
        "Tax Exempt (0%)",
        "Contributions, earnings, and distributions for the specific member.",
      ],
      [
        "3150",
        "Owner Contributions - ARCHIVED / DO NOT USE",
        "Equity",
        "Tax Exempt (0%)",
        "track original contribution total from owners to the business. currently archived and should not be used in the future",
      ],
      [
        "3200",
        "Member Draws - Member 1",
        "Equity",
        "Tax Exempt (0%)",
        "Withdrawals made by each respective member against their capital account during the period.",
      ],
      [
        "3210",
        "Member Draws - Member 2",
        "Equity",
        "Tax Exempt (0%)",
        "Withdrawals made by each respective member against their capital account during the period.",
      ],
      [
        "3220",
        "Member Draws - Member 3",
        "Equity",
        "Tax Exempt (0%)",
        "Withdrawals made by each respective member against their capital account during the period.",
      ],
      ["4000", "Sale of Goods", "Revenue", "Tax Exempt (0%)", "Revenue from selling goods or products."],
      ["4100", "Service Revenue", "Revenue", "Tax Exempt (0%)", "Income earned from providing services to customers."],
      ["4110", "eBay Shipping Income", "Revenue", "Tax Exempt (0%)", "Shipping fees collect from eBay buyers"],
      [
        "4200",
        "Other Revenues",
        "Revenue",
        "Tax Exempt (0%)",
        "Revenue from sources other than the primary business activities.",
      ],
      [
        "4300",
        "Returns and Allowances",
        "Revenue",
        "Tax Exempt (0%)",
        "Deductions for returned merchandise or allowances granted.",
      ],
      [
        "5000",
        "Cost of Goods Sold",
        "Direct Costs",
        "Tax Exempt (0%)",
        "Direct costs of producing goods sold by the business.",
      ],
      [
        "5100",
        "Cost of Goods Sold - Labor",
        "Direct Costs",
        "Tax Exempt (0%)",
        "Labor costs directly associated with producing goods sold.",
      ],
      [
        "5200",
        "Cost of Goods Sold - Supplies",
        "Direct Costs",
        "Tax Exempt (0%)",
        "Costs of supplies used in producing goods sold.",
      ],
      [
        "5300",
        "Shipping & Postage Expense",
        "Direct Costs",
        "Tax Exempt (0%)",
        "Shipping and freight costs for delivering goods sold.",
      ],
      [
        "5900",
        "Inventory Adjustment",
        "Direct Costs",
        "Tax Exempt (0%)",
        "Adjustments made to inventory values to reflect discrepancies or changes.",
      ],
      ["6000", "Advertising", "Expense", "Tax Exempt (0%)", "Expenses for promoting and marketing the business."],
      ["6005", "Startup Costs", "Expense", "Tax on Purchases (0%)", "initial costs incurred during business startup"],
      ["6010", "Amortization", "Depreciation", "Tax Exempt (0%)", "Recovery of the costs of intangible assets."],
      [
        "6020",
        "Bad Debt Expense",
        "Expense",
        "Tax Exempt (0%)",
        "Estimated uncollectible receivables written off as an expense.",
      ],
      [
        "6030",
        "Bank Fees",
        "Expense",
        "Tax Exempt (0%)",
        "Fees charged by banks for account maintenance and transactions.",
      ],
      [
        "6040",
        "Merchant Fees",
        "Expense",
        "Tax Exempt (0%)",
        "Fees paid to credit card processors and other payment services.",
      ],
      [
        "6041",
        "eBay Selling Fees",
        "Expense",
        "Tax Exempt (0%)",
        "Tracks amounts owed related to selling fees on eBay",
      ],
      [
        "6045",
        "eBay Holds & Reserves",
        "Expense",
        "Tax Exempt (0%)",
        "Temporary eBay payout holds, reserves, shipping claims, and withheld funds",
      ],
      [
        "6060",
        "Cleaning and Maintenance",
        "Expense",
        "Tax Exempt (0%)",
        "Costs for cleaning services and maintenance of facilities.",
      ],
      [
        "6070",
        "Commissions Paid",
        "Expense",
        "Tax Exempt (0%)",
        "Payments made to sales agents or employees based on sales performance.",
      ],
      [
        "6080",
        "Computer Expenses",
        "Expense",
        "Tax Exempt (0%)",
        "Costs related to computers and technology used in the business.",
      ],
      [
        "6090",
        "Contract Labor",
        "Expense",
        "Tax Exempt (0%)",
        "Payments for work done by independent contractors or freelancers.",
      ],
      [
        "6100",
        "Depreciation",
        "Depreciation",
        "Tax Exempt (0%)",
        "Recovery of the cost of tangible assets over their useful life.",
      ],
      [
        "6101",
        "Sweat Equity - Member Services - Jesse Gangler",
        "Expense",
        "Tax Exempt (0%)",
        "Account tracking the sweat equity basis owed to Jesse Gangler for extra services rendered to the LLC as reported in company operating agreem",
      ],
      [
        "6110",
        "Dues and Subscriptions",
        "Expense",
        "Tax Exempt (0%)",
        "Fees for memberships in professional organizations and subscriptions to industry publications.",
      ],
      [
        "6120",
        "Employee Benefits",
        "Expense",
        "Tax Exempt (0%)",
        "Costs of benefits provided to employees, such as health insurance and retirement plans.",
      ],
      [
        "6130",
        "Entertainment",
        "Expense",
        "Tax Exempt (0%)",
        "Expenses for entertaining clients and business associates.",
      ],
      [
        "6140",
        "Equipment & Tools",
        "Expense",
        "Tax Exempt (0%)",
        "Cost of purchasing, maintaining, or repairing physical tools and equipment.",
      ],
      [
        "6150",
        "Fines and Penalties",
        "Expense",
        "Tax Exempt (0%)",
        "Fines and penalties incurred due to regulatory violations or other reasons.",
      ],
      [
        "6160",
        "Licenses and Fees",
        "Expense",
        "Tax Exempt (0%)",
        "Fees paid for business licenses and other regulatory requirements.",
      ],
      ["6170", "Insurance - Liability", "Expense", "Tax Exempt (0%)", "Costs for liability insurance coverage."],
      [
        "6180",
        "Insurance - Employee Health",
        "Expense",
        "Tax Exempt (0%)",
        "Costs for health insurance coverage for employees.",
      ],
      ["6190", "Insurance - Life", "Expense", "Tax Exempt (0%)", "Costs for life insurance coverage for employees."],
      [
        "6200",
        "Insurance - Workers Compensation",
        "Expense",
        "Tax Exempt (0%)",
        "Costs for workers' compensation insurance.",
      ],
      [
        "6210",
        "Insurance - Other",
        "Expense",
        "Tax Exempt (0%)",
        "Costs for other types of insurance not categorized elsewhere.",
      ],
      ["6220", "Interest Expense", "Expense", "Tax Exempt (0%)", "Interest costs incurred on borrowed funds."],
      ["6230", "Meals", "Expense", "Tax Exempt (0%)", "Costs of meals incurred during business activities."],
      [
        "6240",
        "Miscellaneous Expense",
        "Expense",
        "Tax Exempt (0%)",
        "Various expenses that do not fit into other specific categories.",
      ],
      ["6250", "Office Expense", "Expense", "Tax Exempt (0%)", "Costs of general office supplies and expenses."],
      [
        "6260",
        "Pension, Profit-Sharing Plans",
        "Expense",
        "Tax Exempt (0%)",
        "Expenses for retirement plans and profit-sharing arrangements for employees.",
      ],
      ["6270", "Postage and Delivery", "Expense", "Tax Exempt (0%)", "Costs for postage and delivery services."],
      [
        "6280",
        "Printing and Stationary",
        "Expense",
        "Tax Exempt (0%)",
        "Expenses for printing materials and office stationery.",
      ],
      [
        "6290",
        "Professional Fees",
        "Expense",
        "Tax Exempt (0%)",
        "Fees paid for professional services such as legal, accounting, and consulting.",
      ],
      ["6300", "Rent - Real Estate", "Expense", "Tax Exempt (0%)", "Payments made for leasing real estate properties."],
      [
        "6310",
        "Rent - Other",
        "Expense",
        "Tax Exempt (0%)",
        "Payments for renting equipment or other non-real estate items.",
      ],
      [
        "6320",
        "Repairs",
        "Expense",
        "Tax Exempt (0%)",
        "Costs associated with fixing and maintaining equipment or facilities.",
      ],
      [
        "6330",
        "Research and Development",
        "Expense",
        "Tax Exempt (0%)",
        "Expenditures on activities aimed at developing new products or services.",
      ],
      [
        "6340",
        "Software & Web",
        "Expense",
        "Tax Exempt (0%)",
        "Software purchases and subscriptions and online services, including website development and hosting.",
      ],
      [
        "6350",
        "Supplies",
        "Expense",
        "Tax Exempt (0%)",
        "Purchases of office or operational supplies needed for day-to-day activities.",
      ],
      [
        "6351",
        "Shipping and Packaging Supplies",
        "Expense",
        "Tax on Purchases (0%)",
        "Supplies needed for packaging and shipping inventory",
      ],
      [
        "6360",
        "Taxes - Payroll",
        "Expense",
        "Tax Exempt (0%)",
        "Employer's portion of payroll taxes, such as Social Security and Medicare.",
      ],
      [
        "6370",
        "Taxes - Property",
        "Expense",
        "Tax Exempt (0%)",
        "Taxes assessed on real estate owned by the business.",
      ],
      ["6380", "Taxes - Other", "Expense", "Tax Exempt (0%)", "Other miscellaneous taxes not categorized elsewhere."],
      [
        "6390",
        "Telephone and Internet",
        "Expense",
        "Tax Exempt (0%)",
        "Costs for telephone and internet services used by the business.",
      ],
      [
        "6391",
        "Taxes - Sales Tax Paid on Purchase",
        "Expense",
        "Tax on Purchases (0%)",
        "Taxes on Sales Tax already collected/remitted on purchases made",
      ],
      [
        "6400",
        "Training and Conferences",
        "Expense",
        "Tax Exempt (0%)",
        "Expenses for employee training programs and attending professional conferences.",
      ],
      [
        "6410",
        "Travel",
        "Expense",
        "Tax Exempt (0%)",
        "Costs for business travel, including transportation, lodging, and meals.",
      ],
      ["6420", "Uniforms", "Expense", "Tax Exempt (0%)", "Expenses for employee uniforms and work-related clothing."],
      [
        "6430",
        "Utilities",
        "Expense",
        "Tax Exempt (0%)",
        "Payments for utilities such as electricity, water, and gas.",
      ],
      [
        "6440",
        "Vehicle Expense",
        "Expense",
        "Tax Exempt (0%)",
        "Expenses related to the operation and maintenance of business vehicles.",
      ],
      ["6450", "Wages and Salaries", "Expense", "Tax Exempt (0%)", "Salaries and wages paid to employees."],
      [
        "6500",
        "Guaranteed Payments",
        "Expense",
        "Tax Exempt (0%)",
        "Represents payments made to partners or LLC members, typically for services rendered or for the use of capital.",
      ],
      [
        "7000",
        "Interest Income",
        "Other Income",
        "Tax Exempt (0%)",
        "Income earned from interest on savings, investments, or other interest-bearing accounts.",
      ],
      [
        "7100",
        "Dividend Income",
        "Other Income",
        "Tax Exempt (0%)",
        "Earnings received from investments in stocks or other securities in the form of dividends.",
      ],
      [
        "7200",
        "Rental and Royalty Income",
        "Other Income",
        "Tax Exempt (0%)",
        "Earnings from renting out property or receiving royalties from intellectual property rights.",
      ],
      [
        "7300",
        "Gain/(Loss) on Disposal of Assets",
        "Other Income",
        "Tax Exempt (0%)",
        "Profit or loss realized when the business sells or disposes of physical assets.",
      ],
      [
        "7350",
        "Gain/(Loss) on Disposal of Investments",
        "Other Income",
        "Tax Exempt (0%)",
        "Profit or loss realized when the business sells or disposes of its investments.",
      ],
      [
        "8000",
        "Charitable Contributions",
        "Expense",
        "Tax Exempt (0%)",
        "Donations made by the business to charitable organizations.",
      ],
      ["8201", "PayPal fees", "Expense", "Tax Exempt (0%)", "PayPal fees"],
      ["9000", "Clearing Account", "Current Asset", "Tax Exempt (0%)", "Account used to hold temporary funds"],
    ].map((r) => r.concat([demoYtd(r[0], r[1], r[2])]));
    const co = b.coa,
      cset = (o) => set({ coa: Object.assign({}, co, o) });
    const GRP = {
      Bank: "Assets",
      "Current Asset": "Assets",
      "Fixed Asset": "Assets",
      "Non-Current Asset": "Assets",
      "Accounts Receivable": "Assets",
      Depreciation: "Assets",
      Inventory: "Assets",
      "Current Liability": "Liabilities",
      "Non-current Liability": "Liabilities",
      "Accounts Payable": "Liabilities",
      "Sales Tax": "Liabilities",
      "Unpaid Expense Claims": "Liabilities",
      Equity: "Equity",
      "Retained Earnings": "Equity",
      "Historical Adjustment": "Equity",
      Revenue: "Revenue",
      "Other Income": "Revenue",
      Sales: "Revenue",
      Expense: "Expenses",
      "Direct Costs": "Expenses",
      Overhead: "Expenses",
    };
    const NEWA = [
      ["", "Venmo business", "Bank", "Tax Exempt (0%)", "New in CARDLOT: Venmo business account (B7 E)", 0],
      [
        "4111",
        "Whatnot Shipping Income",
        "Revenue",
        "Tax Exempt (0%)",
        "New in CARDLOT: shipping charged to Whatnot buyers (B9 B)",
        0,
      ],
      [
        "6042",
        "Whatnot Fees",
        "Expense",
        "Tax Exempt (0%)",
        "New in CARDLOT: Whatnot commission and processing (B9 B)",
        0,
      ],
      [
        "6046",
        "Whatnot Holds & Reserves",
        "Expense",
        "Tax Exempt (0%)",
        "New in CARDLOT: money Whatnot holds on a case (B9 B)",
        0,
      ],
    ];
    const NOTE = {
      6045: "To decide: Xero has this as an expense, but held money is still ours. Make it a current asset? (B9 B)",
    };
    let all = COA.filter((r) => r[0] !== "2000")
      .concat(NEWA)
      .map(([c, n, t, tax, d, y]) => ({
        c,
        n,
        t,
        tax,
        d,
        y,
        isNew: /^New in CARDLOT/.test(d),
        arch: /ARCHIVED/.test(n),
      }))
      .concat(co.extra);
    all = all.map((a) => Object.assign({}, a, co.ov[a.c + "|" + a.n] || {}));
    const q = co.q.toLowerCase(),
      grpOf = (a) => GRP[a.t] || "Other";
    const shown = all.filter(
      (a) =>
        (co.grp === "Archive" ? a.arch : !a.arch && (co.grp === "All" || grpOf(a) === co.grp)) &&
        (!q || (a.c + " " + a.n + " " + a.d).toLowerCase().indexOf(q) >= 0),
    );
    const kOf = (a) => a.c + "|" + a.n,
      chk = co.chk || {},
      nChk = Object.keys(chk).filter((k) => chk[k]).length;
    const selA = co.sel ? all.find((a) => kOf(a) === co.sel) : null;
    const cv = {
      bkCoaGrps: [
        ["All", "All Accounts"],
        ["Assets", "Assets"],
        ["Liabilities", "Liabilities"],
        ["Equity", "Equity"],
        ["Expenses", "Expenses"],
        ["Revenue", "Revenue"],
        ["Archive", "Archive"],
      ].map(([g, l]) => ({
        l,
        cls: co.grp === g ? "coaTab coaTabOn" : "coaTab",
        go: () => cset({ grp: g, sel: null, chk: {} }),
      })),
      bkCoaQ: co.q,
      bkCoaSetQ: (e) => cset({ q: e.target.value }),
      bkCoaNChk: nChk ? nChk + " selected" : "",
      bkCoaArchLabel: co.grp === "Archive" ? "Restore" : "Archive",
      bkCoaRows: shown.map((a) => {
        const k = kOf(a);
        return {
          c: a.c,
          n: a.n,
          d: a.d,
          hasD: !!a.d,
          note: NOTE[a.c] || "",
          hasNote: !!NOTE[a.c],
          t: a.t,
          tax: a.tax,
          ytd: a.y ? m2(a.y) : "",
          on: chk[k] ? "true" : "false",
          ck: !!chk[k],
          bg: chk[k] || co.sel === k ? "var(--sel)" : a.isNew || a.added ? "rgba(27,106,201,.04)" : "transparent",
          tog: () => cset({ chk: Object.assign({}, chk, { [k]: !chk[k] }) }),
          open: () => cset({ sel: co.sel === k ? null : k, add: false }),
        };
      }),
      bkCoaCount: shown.length + " accounts",
      bkCoaArchSel: () => {
        if (!isJ) return onlyJ();
        const ks = Object.keys(chk).filter((k) => chk[k]);
        if (!ks.length) return this.say("Tick one or more accounts first.");
        const ov = Object.assign({}, co.ov);
        ks.forEach((k) => {
          ov[k] = Object.assign({}, ov[k], { arch: co.grp !== "Archive" });
        });
        cset({ ov, chk: {} });
        this.log("Bookkeeping", (co.grp === "Archive" ? "Restored " : "Archived ") + ks.length + " accounts");
        this.say(
          (co.grp === "Archive" ? "Restored " : "Archived ") +
            ks.length +
            " account" +
            (ks.length > 1 ? "s" : "") +
            ". History stays in every report.",
        );
      },
      bkCoaDelSel: () => {
        const ks = Object.keys(chk).filter((k) => chk[k]);
        if (!ks.length) return this.say("Tick one or more accounts first.");
        const used = all.filter((a) => chk[kOf(a)] && a.y);
        if (used.length)
          return this.say(used.length + " of these have transactions, so they can only be archived, not deleted.");
        if (!isJ) return onlyJ();
        const ov = Object.assign({}, co.ov);
        ks.forEach((k) => {
          ov[k] = Object.assign({}, ov[k], { arch: true, deleted: true });
        });
        cset({ ov, chk: {} });
        this.say("Deleted " + ks.length + ". Accounts with no transactions can be deleted.");
      },
      bkCoaTaxSel: () =>
        this.say(
          nChk
            ? "Mockup: pick a new tax rate for the " + nChk + " ticked accounts."
            : "Tick one or more accounts first.",
        ),
      bkCoaPrint: () => this.say("Mockup: the chart would download as a PDF."),
      bkCoaExport: () =>
        this.say(
          "Mockup: the chart would download as a CSV in Xero's format, so it can go back to Xero or to Schultz Tax.",
        ),
      bkCoaImport: () =>
        this.say("Mockup: import a chart CSV in Xero's format. New codes are added, matching codes are updated."),
      bkCoaSel: !!selA,
      bkCoaSelA: selA
        ? {
            c: selA.c || "(no code)",
            n: selA.n,
            t: selA.t,
            tax: selA.tax,
            d: selA.d,
            used: selA.y ? "Has transactions: can be archived, never deleted" : "No transactions yet",
            archL: selA.arch ? "Restore" : "Archive",
          }
        : {},
      bkCoaRename: (e) => {
        if (!selA) return;
        cset({ ov: Object.assign({}, co.ov, { [co.sel]: Object.assign({}, co.ov[co.sel], { n: e.target.value }) }) });
      },
      bkCoaArch: () => {
        if (!isJ) return onlyJ();
        cset({
          ov: Object.assign({}, co.ov, { [co.sel]: Object.assign({}, co.ov[co.sel], { arch: !selA.arch }) }),
          sel: null,
        });
        this.log("Bookkeeping", (selA.arch ? "Restored account " : "Archived account ") + selA.c + " " + selA.n);
        this.say(selA.arch ? "Restored." : "Archived. Its history stays in every report.");
      },
      bkCoaClose: () => cset({ sel: null }),
      bkCoaAdd: co.add,
      bkCoaAddBank: co.add === "bank",
      bkCoaAddTitle: co.add === "bank" ? "Add bank account" : "Add account",
      bkCoaOpenAdd: () =>
        cset({ add: co.add ? false : "acct", sel: null, nf: { code: "", name: "", type: "Expense" } }),
      bkCoaOpenBank: () => cset({ add: co.add ? false : "bank", sel: null, nf: { code: "", name: "", type: "Bank" } }),
      bkNf: co.nf,
      bkNfCode: (e) => cset({ nf: Object.assign({}, co.nf, { code: e.target.value }) }),
      bkNfName: (e) => cset({ nf: Object.assign({}, co.nf, { name: e.target.value }) }),
      bkNfTypes: [
        "Bank",
        "Current Asset",
        "Fixed Asset",
        "Inventory",
        "Current Liability",
        "Equity",
        "Revenue",
        "Other Income",
        "Direct Costs",
        "Expense",
      ].map((t) => ({
        l: t,
        style:
          "border-radius: 4px; padding: 4px 8px; cursor: pointer; font: 500 12px Inter; border: 1px solid " +
          (co.nf.type === t ? "#1b6ac9" : "var(--line2)") +
          "; background: " +
          (co.nf.type === t ? "var(--sel)" : "var(--card)") +
          "; color: var(--text)",
        go: () => cset({ nf: Object.assign({}, co.nf, { type: t }) }),
      })),
      bkNfSave: () => {
        if (!isJ) return onlyJ();
        const c = co.nf.code.trim(),
          n = co.nf.name.trim();
        if (!n || (!c && co.nf.type !== "Bank")) return this.say("Give the account a code and a name.");
        if (c && all.some((a) => a.c === c)) return this.say("Code " + c + " is already used. Codes must be unique.");
        cset({
          extra: co.extra.concat([
            { c, n, t: co.nf.type, tax: "Tax Exempt (0%)", d: "Added by " + s.me, y: 0, added: true },
          ]),
          add: false,
          nf: { code: "", name: "", type: "Expense" },
          grp: "All",
        });
        this.log("Bookkeeping", "Added account " + (c ? c + " " : "") + n + " (" + co.nf.type + ")");
        this.say("Account " + (c || n) + " added.");
      },
    };
    // ---------- year end ----------
    const FOLD = [
      [
        "1. Financial statements",
        "Profit and Loss (year, by month, by channel) · Balance Sheet at Jan 1 and Dec 31 · Trial Balance at Dec 31",
      ],
      [
        "2. Ledgers in Xero's layout",
        "General ledger as Account Transactions (Date, Contact, Description, Reference, Gross, Debit, Credit, Running Balance) · Journal Report",
      ],
      [
        "3. Inventory and COGS",
        "COGS by card · Unsold cards at Dec 31 at cost (equals 1290) · Cards sold in December but paid out in January",
      ],
      [
        "4. Partners",
        "Per partner: opening capital, contributions by type, one-third of profit, draws, closing capital (what each K-1 needs)",
      ],
      [
        "5. Sales tax and 1099s",
        "Michigan sales tax by quarter · 1099-K check: platform gross beside the form amount · 1099-NEC list",
      ],
      [
        "6. Mileage, assets, files",
        "Mileage summary by member and trip · Computers and equipment list · Every receipt, payout file and statement",
      ],
    ];
    const yv = {
      bkYeBuilt: b.ye,
      bkYeNot: !b.ye,
      bkYeBuild: () => {
        if (!isJ) return onlyJ();
        set({ ye: true });
        this.log("Bookkeeping", "Built a preview of CARDLOT Year-End 2026.zip");
        this.say("Preview built. The real package waits until December is locked.");
      },
      bkFolders: FOLD.map(([t, c], i) => ({
        t,
        c,
        open: b.yeOpen === i,
        arrow: b.yeOpen === i ? "▴" : "▾",
        go: () => set({ yeOpen: b.yeOpen === i ? null : i }),
      })),
      bkSend: () => {
        if (!isJ) return onlyJ();
        this.say("Mockup: the zip would go to Schultz Tax with their read-only login.");
      },
      bkYeSteps: [
        ["Close and lock December", "B8 A", "First week of January", !1],
        ["Build the package (one button)", "B11 D", "Any time after the lock", b.ye],
        ["Send to Schultz Tax", "B11 D", "By January 31", !1],
        ["They file the partnership return and K-1s", "B8 C", "Due March 15", !1],
        ["Enter their changes as journals, letter attached", "B8 C", "When they send them", !1],
        ["Lock 2026", "B8 C", "Last step", !1],
      ].map(([t, fc, w, d], i) => ({ n: d ? "✓" : String(i + 1), t, fc, w, bg: d ? "#15803d" : "var(--ink)" })),
    };
    // ---------- home ----------
    const todo = wait
      .map((x) => ({
        i: "🧾",
        t: x.ref + " is filled in",
        s:
          x.cards.length +
          " sales and their COGS · net " +
          m2(x.net) +
          (x.pick && !b.fix[x.id] ? " · 1 card to pick" : " · all checks green"),
        b: "Review",
        go: go("review", { cur: x.id }),
      }))
      .concat(
        lines.filter((l) => lst(l) === "open").length
          ? [
              {
                i: "🏦",
                t: lines.filter((l) => lst(l) === "open").length + ' bank lines need "What is this?"',
                s: "The app could not match them and will not guess",
                b: "Open feeds",
                go: go("feeds"),
              },
            ]
          : [],
      )
      .concat(
        lines.filter((l) => lst(l) === "sug").length
          ? [
              {
                i: "✅",
                t: lines.filter((l) => lst(l) === "sug").length + " bank lines matched, waiting for one click",
                s: "Approve all matched on the feeds page",
                b: "Open feeds",
                go: go("feeds"),
              },
            ]
          : [],
      )
      .concat(
        clearing.length
          ? [
              {
                i: "⏳",
                t: clearing.length + " items in 9000 Clearing",
                s: "Must be empty or explained before month end",
                b: "Open feeds",
                go: go("feeds"),
              },
            ]
          : [],
      );
    const hv = {
      bkTodo: todo,
      bkTodoNone: todo.length === 0,
      bkKpis: [
        ["Business bank", m2(3412.55), "Statement Dec 19", "B7", "var(--ink)", "feeds"],
        ["Card inventory 1290", "$4,812.40", "412 unsold cards, checked by card", "B0", "var(--ink)", "reports"],
        ["Profit this month", "$842.17", "After card cost and fees", "B9", "#15803d", "reports"],
        ["Sales tax owed 2230", "$38.40", "Q4 Michigan return", "B8 B", "var(--ink)", "month"],
        [
          "Waiting on you",
          String(todo.length),
          wait.length + " payouts · " + unrec.length + " bank lines",
          "B0",
          todo.length ? "#d7263d" : "#15803d",
          "review",
        ],
      ].map(([l, v, s2, fc, c, t]) => ({ l, v, s: s2, fc, c, go: go(t) })),
      bkProbs: [
        [
          "🕳️",
          "Whatnot payout of Dec 21 was not requested yet",
          "Request it in Whatnot so it lands before month end",
          "#b45309",
        ],
        [
          "💳",
          "Canva subscription went from $12.99 to $14.99",
          "Same day each month, new amount. Rule updated as a suggestion",
          "var(--link)",
        ],
      ]
        .concat(
          b.up >= 1
            ? [
                [
                  "⏸️",
                  "eBay is holding $24.99 on a case (CL-000377)",
                  "Reply in eBay by Dec 24. Month end watches the hold",
                  "#d7263d",
                ],
              ]
            : [],
        )
        .map(([i, t, s2, c]) => ({ i, t, s: s2, c })),
      bkAppr: b.appr,
      bkHasAppr: b.appr.length > 0,
      bkReading: b.read > 0,
      bkNotReading: !b.read,
      bkReadSteps: STEPS.map((t, i) => ({
        t,
        i: b.read > i + 1 ? "✓" : b.read === i + 1 ? "…" : "○",
        c: b.read > i + 1 ? "#15803d" : b.read === i + 1 ? "var(--link)" : "var(--muted)",
        w: b.read >= i + 1 ? "700" : "400",
      })),
      bkRefused: b.refused,
      bkUpload,
    };
    const tabs = [
      ["home", "Dashboard", "B0 · B11"],
      ["review", "Payouts", "B2 B3 · B11 A"],
      ["feeds", "Reconcile", "B7 · B11 A2"],
      ["reports", "Reports", "B9 C"],
      ["month", "Month end", "B8"],
      ["year", "Year end", "B11 D"],
      ["coa", "Chart of accounts", "B9 B"],
      ["xero", "Import from Xero", "B11 E"],
    ];
    const TT = {
      coa: [
        "Chart of accounts",
        "Your Xero chart, codes and names kept as they are, plus the few new CARDLOT accounts.",
      ],
      xero: ["Import from Xero", "Bring every Xero transaction in as locked history, so reports cover the whole year."],
      home: ["Dashboard", "Sample numbers."],
      review: ["Payouts", "Filled in by the app from the payout file. Check it, then approve."],
      feeds: [
        "Reconcile: Business bank",
        "Statement lines on the left, CARDLOT transactions on the right. OK each match.",
      ],
      month: ["Month end", "The app runs the checks. Jesse closes and locks."],
      reports: ["Reports", "Any date range, compare periods, click a number to see its entries, export like Xero."],
      year: ["Year-end package", "One button builds everything Schultz Tax needs, in Xero's layouts."],
    };
    return Object.assign(
      {
        isBooks: s.screen === "bookkeeping",
        bkTitle: TT[b.tab][0],
        bkSub: TT[b.tab][1],
        bkRole: isJ ? " · you approve and lock" : " · you can look, upload and start drafts. Jesse approves.",
        bkMenus: (() => {
          const nOf = (k) =>
            k === "review"
              ? wait.length
                ? String(wait.length)
                : ""
              : k === "feeds"
                ? unrec.filter((x) => !x.pay).length
                  ? String(unrec.filter((x) => !x.pay).length)
                  : ""
                : "";
          const M = [
            ["dash", "Dashboard", [["home", "Dashboard"]]],
            [
              "biz",
              "Business",
              [
                ["review", "Payouts to review"],
                ["home", "Import a file"],
              ],
            ],
            [
              "acct",
              "Accounting",
              [
                ["feeds", "Bank accounts: reconcile"],
                ["reports", "Reports"],
                ["coa", "Chart of accounts"],
                ["month", "Month end and lock dates"],
                ["year", "Year-end package"],
                ["xero", "Import from Xero"],
              ],
            ],
            ["rep", "Reports", [["reports", "All reports"]]],
          ];
          return M.map(([id, l, items]) => {
            const on =
              items.some((it) => it[0] === b.tab) &&
              (id !== "rep" || b.tab === "reports") &&
              (id !== "acct" || b.tab !== "reports");
            const single = items.length === 1;
            const badge = items.reduce((t, it) => t + (+nOf(it[0]) || 0), 0);
            return {
              l: single ? l : l + " ▾",
              cls: on ? "xMenu xMenuOn" : "xMenu",
              n: badge ? String(badge) : "",
              open: b.menu === id,
              go: () =>
                single
                  ? set({ tab: items[0][0], menu: null, what: null, ev: null })
                  : set({ menu: b.menu === id ? null : id }),
              items: items.map(([k, il]) => ({
                l: il,
                n: nOf(k),
                go: () => set({ tab: k, menu: null, what: null, ev: null }),
              })),
            };
          });
        })(),
        bkTabFc: (tabs.find((t) => t[0] === b.tab) || ["", "", ""])[2],
        bkSide: tabs.map(([k, l, fc]) => ({
          l,
          fc,
          n:
            k === "review"
              ? wait.length
                ? String(wait.length)
                : ""
              : k === "feeds"
                ? unrec.filter((x) => !x.pay).length
                  ? String(unrec.filter((x) => !x.pay).length)
                  : ""
                : "",
          cls: b.tab === k ? "acctTab acctTabOn" : "acctTab",
          go: go(k),
        })),
        bkHome: b.tab === "home",
        bkReview: b.tab === "review",
        bkFeeds: b.tab === "feeds",
        bkMonth: b.tab === "month",
        bkXero: b.tab === "xero",
        bkCoa: b.tab === "coa",
        bkReports: b.tab === "reports",
        bkYear: b.tab === "year",
        bkWait: wait.map((x) => ({
          ref: x.ref,
          date: x.date,
          n: String(x.cards.length),
          net: m2(x.net),
          status: x.pick && !b.fix[x.id] ? "Draft · 1 to fix" : "Draft · ready",
          go2: go("review", { cur: x.id }),
          style:
            "border-radius: 4px; padding: 5px 10px; cursor: pointer; font: 500 13px Inter; border: 1px solid " +
            (p && p.id === x.id ? "#1b6ac9" : "var(--line2)") +
            "; background: " +
            (p && p.id === x.id ? "var(--sel)" : "var(--card)") +
            "; color: var(--text)",
          go: () => set({ cur: x.id }),
        })),
        bkGoFeeds: go("feeds"),
        bkNoWait: !p,
        bkGoHome: go("home"),
      },
      rv,
      fv,
      mv,
      rv2,
      yv,
      hv,
      xr,
      xr2,
      xv,
      cv,
      bv,
      {
        bkRows2:
          b.rep === "jr" || b.rep === "at"
            ? (b.rep === "jr" ? jrRows : atRows).map((r) => ({
                k: r.k,
                sub: r.sub || "",
                hasSub: !!r.sub,
                v: r.v,
                c: r.c,
                d: r.d || "",
                click: false,
                plain: true,
                go: () => {},
                drill: [],
                bold: r.bold ? "700" : "400",
                fs: "13px",
                ind: r.head || r.bold ? "10px" : "26px",
                tb: r.head
                  ? "padding-top: 14px; background: var(--soft);"
                  : r.k === "Total"
                    ? "border-top: 1px solid var(--line2);"
                    : "",
              }))
            : rv2.bkRows2.map((r) => Object.assign({ d: "", sub: "", hasSub: false }, r)),
        bkRepHas: b.rep !== "jr" && b.rep !== "at",
        bkRepNone: ["pl", "bs", "cogs", "cap", "jr", "at"].indexOf(b.rep) < 0,
        bkWatch: [
          ["4000 Sale of Goods", "$1,377.89", "$9,842.10"],
          ["5000 Cost of Goods Sold", "$617.44", "$4,410.25"],
          ["6041 eBay Selling Fees", "$187.39", "$1,338.50"],
          ["5300 Shipping and Postage", "$98.32", "$702.30"],
          ["1290 Card Inventory (balance)", "", "$4,812.40"],
          ["2230 Sales Tax (balance)", "", "$38.40"],
        ].map(([a, m, y]) => ({ a, m, y })),
      },
    );
  },
};
