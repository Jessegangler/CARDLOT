// View model for operations: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

export const operationsMethods = {
  /* ==========================================================================
     S.A.B.O. AI  (Sales, Acquisitions, Bookkeeping, Operations)  ·  concept doc "Sabo AI concept"
     RULE FOR THE BACKEND: Sabo only DRAFTS. Nothing is listed, posted, sent or spent until a partner clicks.
       Every click goes to audit_log (History) with who, when, and what Sabo suggested vs what the partner did.
     Bookkeeping Sabo (payout drop-in, bank coding) already lives in the Bookkeeping hub. This method feeds:
       1) the "Sell on eBay" panel inside the card details window (one-click listing),
       2) the S.A.B.O. AI screen (price watch, buy check, show day, shipping watch, Whatnot groundwork).
     PRICE MATH (one shared helper on the server, same numbers everywhere):
       handling = $0.75 supplies per card (sleeve, top loader, envelope)  ·  fees = 15% of price (final value fee + per-order fee + ad rate; tune from real payouts)
       target   = (cost + handling) / (1 - 0.15 - 0.30)   -> price that keeps a 30% margin
       floor    = (cost + handling) / (1 - 0.15 - 0.20)   -> under this we make less than 20%: warn
       market   = median of the last 90 days of eBay SOLD prices for the same card (same parallel, raw vs graded)
       recommended = market rounded down to .99, but never below floor. No sales found -> use target and say so.
       price jump = market >= cost x 1.30 on an unsold card -> notification "List at $X" (once per card per week)
     SOLD-PRICE SOURCE: TBD. eBay's sold-data API (Marketplace Insights) is restricted access; confirm access or pick a comps provider
       before building. The Browse API only shows ACTIVE listings, which is not enough for sold prices.
     ========================================================================== */
  /* ==========================================================================
     OPERATIONS HUB (screen 'ops'): company files (Documents) + Mileage log. Linked from Sabo > Operations.
     DOCUMENTS BACKEND: table documents (id, folder, name, file_key, size, uploaded_by, uploaded_at, tags, expires_on). Files in private object storage
       (for example S3 with server-side encryption), signed download links only. Search = name + tags (+ PDF text later). Delete = soft delete, Jesse only, logged.
       Never show account, EIN or ID numbers in names or previews; the mock uses placeholder names. Import from Google Drive later = one-time upload, not a sync.
     MILEAGE BACKEND: table mileage_legs (id, date, driver, vehicle, category, event, leg_no, start, destination, miles, miles_source, parking, tolls, purpose, event_id?, created_by). One row per ONE-WAY leg, like Jesse's sheet.
       Business miles x the IRS business rate in effect on the trip date (table mileage_rates with effective_from/through; 2026: 72.5 cents Jan 1 to Jun 30, 76 cents Jul 1 to Dec 31 after the IRS mid-year increase). Parking and tolls tracked separately, never added to the mileage rate.
       Sabo drafts a trip from each calendar show (the event's place, round trip); a partner confirms the miles. Year-end export = CSV/XLSX in the IRS log layout
       in the same columns as Jesse's sheet, plus the Year-End Summary (by member, by category, by event), added to the year-end package folder for Schultz Tax (B8 C).
       Columns (from Jesse's sheet): Date, Driver / Member, Vehicle, Trip Category, Event / Activity, Leg #, Starting Location, Destination, Miles, Miles Source, Business Miles, IRS Rate, Mileage Amount, Parking, Tolls, Trip Total, Business Purpose / Notes.
       Saved routes (Route Distances tab) = table saved_routes (from, to, one_way_miles, source): fills miles when left blank. Import his sheet once with the same columns.
     ========================================================================== */
  opsVals(s) {
    const o = s.ops,
      setO = (x) => this.setState({ ops: Object.assign({}, this.state.ops, x) });
    const FOLDERS = [
      ["Formation", "🏛️"],
      ["Tax and licenses", "🧾"],
      ["Banking", "🏦"],
      ["Insurance", "🛡️"],
      ["Partners", "🤝"],
      ["Year-end packages", "📦"],
      ["Receipts", "🧷"],
    ];
    const DOCS = [
      ["Articles of Organization (Michigan LLC).pdf", "Formation", "Jesse", "Mar 1, 2026", "412 KB"],
      ["Operating agreement, signed.pdf", "Formation", "Jesse", "Mar 3, 2026", "1.1 MB"],
      ["IRS EIN confirmation letter.pdf", "Tax and licenses", "Jesse", "Mar 4, 2026", "96 KB"],
      ["DBA certificate (CardLot).pdf", "Tax and licenses", "Jesse", "Mar 9, 2026", "220 KB"],
      ["Michigan sales tax license.pdf", "Tax and licenses", "Jesse", "Mar 20, 2026", "180 KB"],
      ["Bank account opening documents.pdf", "Banking", "Jesse", "Mar 5, 2026", "640 KB"],
      ["Partner contributions, 2026.xlsx", "Partners", "Jesse", "Mar 17, 2026", "38 KB"],
      ["Card show table insurance.pdf", "Insurance", "Lucas", "Jul 30, 2026", "310 KB"],
      ["2025 package for Schultz Tax.zip", "Year-end packages", "Jesse", "Feb 10, 2026", "8.4 MB"],
      ["Top loaders and sleeves, Dec order.jpg", "Receipts", "Jaren", "Dec 12, 2026", "1.8 MB"],
    ].concat(o.added);
    const q = o.q.trim().toLowerCase(),
      shown = DOCS.filter(
        (d) => (o.folder === "All" || d[1] === o.folder) && (!q || d[0].toLowerCase().indexOf(q) >= 0),
      );
    /* Columns match Jesse's "CARDLOT 2026 Travel Mileage Tracker" sheet: one row per ONE-WAY leg.
       [date, driver, vehicle, category, event, leg #, start, destination, miles, miles source, parking, tolls, purpose]. Rate is looked up by date (rates table). */
    const RATES = [
        ["2026-01-01", "2026-06-30", 0.725],
        ["2026-07-01", "2026-12-31", 0.76],
      ],
      rateOn = (d) => (RATES.find((r) => d >= r[0] && d <= r[1]) || RATES[RATES.length - 1])[2];
    const CATS = [
      "Card Show",
      "Partner Meetup / Coordination",
      "Inventory Pickup / Drop-off",
      "Post Office / Supplies",
      "Other Business Travel",
    ];
    const ROUTES = {
      "Home base|Saginaw show hall": 38,
      "Home base|Bay City show hall": 52,
      "Home base|Post office": 3,
      "Home base|Lansing card shop": 44,
      "Home base|Grand Rapids show hall": 71,
    };
    const routeMi = (a, b) => ROUTES[a + "|" + b] || ROUTES[b + "|" + a] || 0;
    const L = (d, who, car, cat, ev, leg, a, b, mi, src, park, toll, why) => [
      d,
      who,
      car,
      cat,
      ev,
      leg,
      a,
      b,
      mi,
      src,
      park,
      toll,
      why,
    ];
    const TR = [
      L(
        "2026-12-14",
        "Lucas",
        "Lucas car",
        "Card Show",
        "Saginaw Card Show 3",
        1,
        "Home base",
        "Saginaw show hall",
        38,
        "Google Maps",
        5,
        0,
        "Buy inventory at the show",
      ),
      L(
        "2026-12-14",
        "Lucas",
        "Lucas car",
        "Card Show",
        "Saginaw Card Show 3",
        2,
        "Saginaw show hall",
        "Home base",
        38,
        "Route table",
        0,
        0,
        "Return from show",
      ),
      L(
        "2026-12-05",
        "Lucas",
        "Lucas car",
        "Card Show",
        "Bay City Card Show",
        1,
        "Home base",
        "Bay City show hall",
        52,
        "Google Maps",
        0,
        0,
        "Selling table",
      ),
      L(
        "2026-12-05",
        "Lucas",
        "Lucas car",
        "Card Show",
        "Bay City Card Show",
        2,
        "Bay City show hall",
        "Home base",
        52,
        "Route table",
        0,
        0,
        "Return from show",
      ),
      L(
        "2026-11-22",
        "Jesse",
        "Jesse car",
        "Post Office / Supplies",
        "Shipping drop-off",
        1,
        "Home base",
        "Post office",
        3,
        "Odometer",
        0,
        0,
        "Drop off sold cards, buy top loaders",
      ),
      L(
        "2026-11-08",
        "Jaren",
        "Jaren car",
        "Inventory Pickup / Drop-off",
        "Collection buy",
        1,
        "Home base",
        "Lansing card shop",
        44,
        "Google Maps",
        0,
        0,
        "Pick up a purchased collection",
      ),
      L(
        "2026-11-08",
        "Jaren",
        "Jaren car",
        "Inventory Pickup / Drop-off",
        "Collection buy",
        2,
        "Lansing card shop",
        "Home base",
        44,
        "Route table",
        0,
        0,
        "Return with inventory",
      ),
      L(
        "2026-04-30",
        "Lucas",
        "Lucas car",
        "Card Show",
        "Grand Rapids Card Show",
        1,
        "Home base",
        "Grand Rapids show hall",
        71,
        "Google Maps",
        8,
        0,
        "Buy the Schultz lot",
      ),
      L(
        "2026-04-30",
        "Lucas",
        "Lucas car",
        "Card Show",
        "Grand Rapids Card Show",
        2,
        "Grand Rapids show hall",
        "Home base",
        71,
        "Route table",
        0,
        0,
        "Return from show",
      ),
    ].concat(o.trips);
    const amt = (t) => t[8] * rateOn(t[0]);
    const total = TR.reduce((a, t) => a + t[8], 0),
      totAmt = TR.reduce((a, t) => a + amt(t), 0),
      totPT = TR.reduce((a, t) => a + t[10] + t[11], 0);
    const byWho = ["Jesse", "Lucas", "Jaren"].map((w) => {
      const r = TR.filter((t) => t[1] === w);
      return { w, m: r.reduce((a, t) => a + t[8], 0) + " mi", d: "$" + r.reduce((a, t) => a + amt(t), 0).toFixed(2) };
    });
    const byCat = CATS.map((c) => {
      const r = TR.filter((t) => t[3] === c);
      return {
        c,
        m: r.reduce((a, t) => a + t[8], 0) + " mi",
        d: "$" + r.reduce((a, t) => a + amt(t) + t[10] + t[11], 0).toFixed(2),
      };
    });
    const f = o.form,
      setF = (x) => setO({ form: Object.assign({}, this.state.ops.form, x) }),
      mi = parseFloat(f.miles) || routeMi(f.from, f.to);
    const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      dfmt = (d) => M[+d.slice(5, 7) - 1] + " " + +d.slice(8, 10);
    return {
      isOps: s.screen === "ops",
      opsDocs: o.tab === "docs",
      opsMiles: o.tab === "miles",
      opsHistory: o.tab === "history",
      // Operations › History reads the same log as Notifications › History. BACKEND: GET /api/audit-log.
      bizHist: s.hist,
      opsTabs: [
        ["docs", "Documents"],
        ["miles", "Mileage log"],
        ["history", "History"],
      ].map(([k, l]) => ({ l, cls: o.tab === k ? "acctTab acctTabOn" : "acctTab", go: () => setO({ tab: k }) })),
      opsFolders: [["All", "🗂️"]].concat(FOLDERS).map(([l, i]) => ({
        l,
        i,
        n: String(l === "All" ? DOCS.length : DOCS.filter((d) => d[1] === l).length),
        cls: o.folder === l ? "sp spOn" : "sp",
        go: () => setO({ folder: l }),
      })),
      opsQ: o.q,
      opsSetQ: (e) => setO({ q: e.target.value }),
      opsFolderName: o.folder === "All" ? "All files" : o.folder,
      opsFiles: shown.map(([name, folder, by, at, size]) => ({
        name,
        folder,
        by,
        at,
        size,
        open: () => this.say("Opens a private download link (mock)."),
      })),
      opsNone: !shown.length,
      showExpense: o.expenseOpen,
      openExpense: () => setO({ expenseOpen: true }),
      closeExpense: () => setO({ expenseOpen: false }),
      saveExpense: (total, receiptProblem = null) => {
        setO({ expenseOpen: false });
        const receipt = receiptProblem ? ` The receipt did not save: ${receiptProblem}` : "";
        this.say(`Expense saved as a draft: ${total}. Jesse posts it.${receipt}`);
      },
      showPartnerMoney: o.partnerMoneyOpen,
      openPartnerMoney: () => setO({ partnerMoneyOpen: true }),
      closePartnerMoney: () => setO({ partnerMoneyOpen: false }),
      savePartnerMoney: (what, partner, amount, posted) => {
        setO({ partnerMoneyOpen: false });
        this.say(`${what}: ${partner}, ${amount}. ${posted ? "Posted." : "Saved as a draft for Jesse."}`);
      },
      sayMileage: (message) => this.say(message),
      opsUpload: () => {
        const fd = o.folder === "All" ? "Receipts" : o.folder;
        setO({
          added: o.added.concat([["New upload " + (o.added.length + 1) + ".pdf", fd, s.me, "Dec 21, 2026", "240 KB"]]),
        });
        this.log("System", s.me + " uploaded a file to " + fd);
        this.say("Uploaded to " + fd + ".");
      },
      opsTrips: TR.slice()
        .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : a[5] - b[5]))
        .map((t) => ({
          d: dfmt(t[0]),
          who: t[1],
          car: t[2],
          cat: t[3],
          ev: t[4],
          leg: String(t[5]),
          route: t[6] + " → " + t[7],
          m: String(t[8]),
          src: t[9],
          rate: "$" + rateOn(t[0]).toFixed(3),
          amt: "$" + amt(t).toFixed(2),
          pt: t[10] + t[11] ? "$" + (t[10] + t[11]).toFixed(2) : "—",
          why: t[12],
        })),
      opsTotal: total.toLocaleString() + " mi",
      opsDed: "$" + totAmt.toFixed(2),
      opsPT: "$" + totPT.toFixed(2),
      opsAll: "$" + (totAmt + totPT).toFixed(2),
      opsTripsN: String(TR.length),
      opsByWho: byWho,
      opsByCat: byCat,
      opsF: f,
      opsCats: CATS.map((c) => ({ c })),
      opsSetDate: (e) => setF({ date: e.target.value }),
      opsSetWho: (e) => setF({ who: e.target.value }),
      opsSetCar: (e) => setF({ car: e.target.value }),
      opsSetCat: (e) => setF({ cat: e.target.value }),
      opsSetEv: (e) => setF({ ev: e.target.value }),
      opsSetFrom: (e) => setF({ from: e.target.value }),
      opsSetTo: (e) => setF({ to: e.target.value }),
      opsSetMiles: (e) => setF({ miles: e.target.value }),
      opsSetSrc: (e) => setF({ src: e.target.value }),
      opsSetPark: (e) => setF({ park: e.target.value }),
      opsSetTolls: (e) => setF({ tolls: e.target.value }),
      opsSetWhy: (e) => setF({ purpose: e.target.value }),
      opsCalc: mi
        ? mi +
          " miles" +
          (!f.miles && routeMi(f.from, f.to) ? " (from saved routes)" : "") +
          " × $" +
          rateOn(f.date).toFixed(3) +
          " = $" +
          (mi * rateOn(f.date)).toFixed(2)
        : "Type the miles, or pick a saved route",
      opsSabo: () =>
        setF({
          date: "2026-12-21",
          who: "Lucas",
          car: "Lucas car",
          cat: "Card Show",
          ev: "Saginaw card show (Table 14)",
          from: "Home base",
          to: "Saginaw show hall",
          miles: "",
          src: "Route table",
          park: "",
          tolls: "",
          purpose: "Selling table at the show",
        }),
      opsLog: () => {
        if (!f.to || !mi || !f.purpose) return this.say("Fill in destination, miles and business purpose.");
        const leg = TR.filter((t) => t[0] === f.date && t[1] === f.who).length + 1;
        setO({
          trips: o.trips.concat([
            L(
              f.date,
              f.who,
              f.car || f.who + " car",
              f.cat,
              f.ev || "—",
              leg,
              f.from,
              f.to,
              mi,
              f.miles ? f.src : "Route table",
              parseFloat(f.park) || 0,
              parseFloat(f.tolls) || 0,
              f.purpose,
            ),
          ]),
          form: Object.assign({}, f, {
            from: f.to,
            to: f.from,
            miles: "",
            park: "",
            tolls: "",
            purpose: "Return: " + f.purpose,
          }),
        });
        this.log(
          "System",
          s.me + " logged a mileage leg: " + f.who + ", " + f.from + " to " + f.to + ", " + mi + " mi",
        );
        this.say("Leg logged. The return leg is filled in below; log it when you are back.");
      },
      opsExport: () => {
        this.log("Bookkeeping", s.me + " exported the 2026 mileage log (" + total + " mi) to the year-end package");
        this.say(
          "Mock: CARDLOT 2026 Travel Mileage Tracker.xlsx made in your sheet's layout and added to Year-end packages.",
        );
      },
    };
  },
};
