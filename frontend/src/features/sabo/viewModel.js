// View model for sabo: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

export const saboMethods = {
  saboVals(s, cards) {
    const HANDLING = 0.75,
      FEE = 0.15;
    const money = (v) => parseFloat(String(v || "").replace(/[^0-9.]/g, "")) || 0,
      f2 = (n) => "$" + n.toFixed(2);
    /* MOCK: recent eBay sold prices per card. BACKEND: GET /sabo/comps/{serial} -> [{ date, price, title, url }] */
    const COMPS = {
      "CL-000413": [
        ["Dec 18", 14.0],
        ["Dec 15", 12.5],
        ["Dec 11", 15.5],
        ["Dec 6", 11.99],
      ],
      "CL-000530": [
        ["Dec 19", 42.5],
        ["Dec 16", 38.0],
        ["Dec 12", 44.0],
        ["Dec 3", 35.0],
      ],
      "CL-000502": [
        ["Dec 17", 6.5],
        ["Dec 9", 5.99],
        ["Nov 30", 7.25],
      ],
      "CL-000451": [
        ["Dec 20", 172.0],
        ["Dec 14", 160.0],
        ["Dec 8", 155.0],
      ],
      "CL-000412": [
        ["Dec 10", 1.99],
        ["Dec 2", 2.25],
      ],
      "CL-000201": [
        ["Dec 13", 18.5],
        ["Dec 1", 16.0],
      ],
      "CL-000388": [
        ["Dec 15", 24.0],
        ["Dec 4", 21.5],
        ["Nov 28", 26.0],
      ],
    };
    const med = (a) => {
      const v = a.slice().sort((x, y) => x - y),
        m = Math.floor(v.length / 2);
      return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
    };
    const to99 = (n) => (n < 1 ? n : Math.floor(n) + 0.99 <= n ? Math.floor(n) + 0.99 : Math.floor(n) - 0.01);
    const calc = (c) => {
      const cost = money(c.cost),
        comps = COMPS[c.serial] || [],
        market = comps.length ? med(comps.map((x) => x[1])) : 0;
      const target = (cost + HANDLING) / (1 - FEE - 0.3),
        floor = (cost + HANDLING) / (1 - FEE - 0.2);
      const rec = market ? Math.max(to99(market), Math.ceil(floor) - 0.01) : Math.ceil(target) - 0.01;
      const up = cost && market ? (market - cost) / cost : 0,
        listed = money(c.listed);
      let say = "Hold: no recent sales found",
        act = "",
        kind = "none";
      if (c.status === "Hold" && market && market >= cost * 1.3) {
        say = "List now at " + f2(rec);
        act = "List on eBay";
        kind = "list";
      } else if (c.status === "Hold" && market) {
        say = "Market is under our floor (" + f2(floor) + "). Keep for a show or a bundle.";
        kind = "below";
      } else if (c.status === "Listed" && market && listed && listed < market * 0.95) {
        say = "Raise price to " + f2(rec) + " (listed at " + f2(listed) + ")";
        act = "Review price";
        kind = "raise";
      } else if (c.status === "Listed" && market && listed > market * 1.2 && rec < listed - 0.25) {
        say = "Drop price to " + f2(rec) + " (listed at " + f2(listed) + ")";
        act = "Review price";
        kind = "drop";
      } else if (c.status === "Listed") {
        say = "Price looks right";
        kind = "ok";
      } else if (c.status === "At grader") {
        say = "At the grader. Sabo will price it when it comes back.";
        kind = "none";
      }
      return { cost, comps, market, target, floor, rec, up, kind, say, act };
    };
    const openDraft = (c) => {
      const k = calc(c);
      this.setState({
        sel: c,
        ebay: c.serial,
        ebayF: {
          title: c.title.slice(0, 80),
          price: k.rec.toFixed(2),
          cond: "Near mint or better",
          ship: "env",
          offer: true,
          photos: c.photo ? 2 : 0,
        },
      });
    };
    this._sbOpen = (serial) => {
      const c = cards.find((x) => x.serial === serial);
      if (c) openDraft(c);
    };
    /* ---- 1) Sell on eBay panel in card details ---- */
    const sel = s.sel ? cards.find((c) => c.serial === s.sel.serial) || s.sel : null;
    const sk = sel ? calc(sel) : calc(cards[0]);
    const F = s.ebayF || {},
      p = money(F.price),
      fees = p * FEE,
      net = p - fees - sk.cost - HANDLING,
      mg = p ? net / p : 0;
    const setF = (o) => this.setState({ ebayF: Object.assign({}, this.state.ebayF, o) });
    const specs = sel
      ? [
          ["Sport", s.sportOv[sel.serial] || sel.sport],
          ["Player", sel.player],
          ["Season", sel.year],
          ["Set", sel.set],
          ["Card number", sel.num],
          ["Parallel", sel.par],
          ["Rookie", sel.rc === "Yes" ? "Yes" : sel.rc === "—" ? "—" : "No"],
          ["Print run", sel.run],
        ].map(([k, v]) => ({ k, v: v && v !== "—" ? v : "not filled", miss: !v || v === "—" }))
      : [];
    const sellVals = {
      sbCanSell: !!sel && (sel.status === "Hold" || sel.status === "Listed"),
      sbSay: sk.say,
      sbMarket: sk.market ? f2(sk.market) + " (" + sk.comps.length + " sold, last 90 days)" : "no recent sales found",
      sbRec: f2(sk.rec),
      sbSellLabel: sel && sel.status === "Listed" ? "Revise eBay listing" : "List on eBay",
      sbOpenDraft: () => sel && openDraft(sel),
      sbDraftOpen: !!sel && s.ebay === sel.serial,
      sbCloseDraft: () => this.setState({ ebay: null }),
      sbWhatnot: () => this.say("Whatnot listing is coming later. For now list it by hand in the Whatnot app."),
      ebTitle: F.title || "",
      ebTitleN: (F.title || "").length + " / 80",
      ebTitleLong: (F.title || "").length > 80,
      ebSetTitle: (e) => setF({ title: e.target.value }),
      ebPrice: F.price || "",
      ebSetPrice: (e) => setF({ price: e.target.value }),
      ebUseRec: () => setF({ price: sk.rec.toFixed(2) }),
      ebCond: F.cond,
      ebSetCond: (e) => setF({ cond: e.target.value }),
      ebShip: F.ship,
      ebSetShip: (e) => setF({ ship: e.target.value }),
      ebOffer: F.offer ? "true" : "false",
      ebToggleOffer: () => setF({ offer: !F.offer }),
      ebOfferBox: F.offer ? "☑" : "☐",
      ebSpecs: specs,
      ebMissing: specs.filter((x) => x.miss).length,
      ebPhotos: F.photos ? F.photos + " scans attached (front and back)" : "No scan yet. eBay needs at least 1 photo.",
      ebNoPhoto: !F.photos,
      ebComps: sk.comps.map(([d, v]) => ({ d, v: f2(v) })),
      ebHasComps: sk.comps.length > 0,
      sbNoComps: !sk.comps.length,
      ebFees: "−" + f2(fees),
      ebCost: "−" + f2(sk.cost),
      ebHand: "−" + f2(HANDLING),
      ebNet: (net < 0 ? "−" : "") + f2(Math.abs(net)),
      ebMargin: Math.round(mg * 100) + "%",
      ebTarget: f2(sk.target),
      ebFloor: f2(sk.floor),
      ebLow: p > 0 && p < sk.floor,
      ebHigh: sk.market > 0 && p > sk.market * 1.25,
      ebUploadLabel: p > 0 && p < sk.floor ? "Upload anyway" : "Upload to eBay",
      ebUpload: () => {
        if (!sel) return;
        if (!p) return this.say("Add a price first.");
        if (!F.photos) return this.say("Add a photo first. eBay needs at least 1.");
        const wasListed = sel.status === "Listed";
        this.setState({
          ebay: null,
          listedOv: Object.assign({}, s.listedOv, { [sel.serial]: { price: f2(p), at: "Dec 21" } }),
        });
        this.log(
          "Sales",
          (wasListed ? "Revised eBay listing " : "Listed on eBay ") +
            sel.serial +
            " at " +
            f2(p) +
            " (Sabo suggested " +
            f2(sk.rec) +
            ")",
        );
        this.say((wasListed ? "eBay listing updated: " : "Listed on eBay: ") + sel.serial + " at " + f2(p) + ".");
      },
    };
    /* ---- 2) S.A.B.O. AI screen ---- */
    const sb = s.sabo,
      setS = (o) => this.setState({ sabo: Object.assign({}, this.state.sabo, o) });
    const rows = cards
      .filter((c) => c.status === "Hold" || c.status === "Listed" || c.status === "At grader")
      .map((c) => {
        const k = calc(c);
        return {
          serial: c.serial,
          title: c.title,
          status: c.status,
          sbg: c.sbg,
          sfg: c.sfg,
          cost: c.cost,
          listed: c.listed,
          market: k.market ? f2(k.market) : "—",
          n: k.comps.length ? k.comps.length + " sold" : "",
          up: k.market && k.cost ? (k.up >= 0 ? "+" : "") + Math.round(k.up * 100) + "%" : "—",
          upC: k.up >= 0.3 ? "#15803d" : "var(--muted)",
          say: k.say,
          act: k.act,
          hasAct: !!k.act,
          sayC: { list: "#15803d", raise: "#1d4ed8", drop: "#b45309", below: "#b45309" }[k.kind] || "var(--muted)",
          kind: k.kind,
          go: () => {
            this.setState({ screen: "inventory", tab: "db" });
            openDraft(c);
          },
        };
      });
    const order = { list: 0, raise: 1, drop: 2, below: 3, ok: 4, none: 5 };
    rows.sort((a, b) => order[a.kind] - order[b.kind]);
    /* Buy check. MOCK lookups. BACKEND: POST /sabo/buy-check { photo | text, ask } -> { match, comps, market, maxBuy, verdict } (card match by scanner or title search) */
    const BUY = [
      ["2024-25 Panini Select Victor Wembanyama Concourse Silver #9", [42.5, 38, 44, 35]],
      ["2024 Prizm Caitlin Clark #22 Silver", [61, 55, 68, 58, 64]],
      ["2023 Donruss Optic CJ Stroud Rated Rookie", [9.5, 11, 8.75]],
      ["2025 Bowman Chrome Paul Skenes Mojo Refractor #30", [6.5, 5.99, 7.25]],
    ];
    const bc = BUY[sb.buy] || BUY[0],
      bm = med(bc[1]),
      maxBuy = Math.max(0, bm * (1 - FEE - 0.3) - HANDLING),
      ask = money(sb.ask);
    const verdict = !ask
      ? ""
      : ask <= maxBuy
        ? "BUY"
        : ask <= maxBuy * 1.3
          ? "COUNTER AT " + f2(Math.floor(maxBuy))
          : "PASS";
    const atAsk = ask ? (bm * (1 - FEE) - HANDLING - ask) / bm : 0;
    const showList = cards
      .filter((c) => c.status === "Hold")
      .map((c) => {
        const k = calc(c);
        return { serial: c.serial, title: c.title, cost: c.cost, floor: f2(Math.ceil(k.floor) - 0.01), ask: f2(k.rec) };
      });
    const SHIP = [
      ["CL-000201", "2025 Topps Finest Cooper Flagg Finishers RC", "eBay", "Dec 20", "Dec 23", "Grand Rapids, MI"],
      ["CL-000233", "2026 Topps Collector Kit Shohei Ohtani #MLB-1", "eBay", "Dec 19", "Dec 22", "Austin, TX"],
      ["CL-000318", "2022 Bowman Jackson Chourio #BCP-79 (RC)", "eBay", "Dec 18", "Dec 21", "Tampa, FL"],
    ];
    const todo = [
      [
        "Lucas",
        "Saginaw show: print the run sheet (" + showList.length + " Hold cards with floor prices)",
        "2026-12-21",
      ],
      ["Lucas", "Saginaw show: bring the $5 box and the cash box", "2026-12-21"],
      ["Jesse", "Saginaw show: deposit the cash and add it in Bookkeeping", "2026-12-22"],
      ["Jesse", "Saginaw show: check the mileage trip Sabo filled in (Operations, Mileage log)", "2026-12-22"],
      ["Jaren", "Saginaw show: ship cards sold to online buyers during the show", "2026-12-23"],
      ["Lucas", "Saginaw show: add cards bought at the show (Bulk add)", "2026-12-22"],
    ];
    /* DEAL ALERT RULES (per partner, Closing soon). Each partner keeps their own rule; everyone can see everyone's.
       rule = { on, min, max (current bid range, $), stages: [{ m: minutes before end, via: 'app' | 'push' | 'off' }], devices (phones with push turned on), qFrom, qTo (quiet hours, local time) }.
       BACKEND: table deal_alert_rules (user_id, ...). The deal job (every 1 minute while any rule has a 5-minute stage, else every 5) checks each deal against each rule:
         send a stage when: rule.on AND min <= current bid <= max AND minutes left <= stage.m AND that stage was not sent yet for this item+user
         AND it is still a deal (bid + shipping <= maxBid) at that moment. Each stage re-checks, so a deal that ran past range stops alerting.
         Push only to devices this partner turned on, and not in quiet hours (quiet hours turn a push stage into an in-app alert).
         Log every send (user, item, stage, channel, price at send) in alert_log and History.
       PHONE ALERTS = free Web Push, no texting service and no phone numbers:
         - The app is an installable web app (PWA): web app manifest + service worker. The service worker shows the push notification and opens the deal on tap.
         - Server keeps a VAPID key pair (public key goes to the browser). "Turn on phone alerts" asks notification permission, then pushManager.subscribe(...)
           and POSTs the subscription to /me/push-subscriptions. One row per device: push_subscriptions (user_id, endpoint, keys p256dh + auth, device label, created_at, last_ok_at).
         - Send with a Web Push library (for example web-push on Node). A 404/410 reply means that device unsubscribed: delete the row.
         - iPhone/iPad: push only works after the app is added to the Home Screen (Safari share menu, iOS 16.4 or later) and opened from there. Android Chrome and desktop work in the browser.
         - Payload stays small: card title, time left, bid, max bid, deal id. No account or ID numbers.
         - If a partner has no device turned on, "Push to my phone" stages fall back to in-app alerts.
       */
    const myRule = sb.rules[s.me] || sb.rules.Jesse;
    const setR = (o) => setS({ rules: Object.assign({}, sb.rules, { [s.me]: Object.assign({}, myRule, o) }) });
    const inRange = (r, bid) => r.on && money(r.min) <= bid && bid <= (money(r.max) || Infinity);
    const sample = (d) =>
      d.t +
      " ends in " +
      d.mins +
      ". Bid " +
      d.bid +
      " + " +
      d.ship +
      " ship. Sold median " +
      d.market +
      ". Bid up to " +
      d.maxBid +
      ". Tap to open.";
    /* CLOSING SOON (Sabo Acquisitions, deal finder). NOTIFY ONLY: Sabo never bids. A partner opens the eBay link and bids by hand.
       BACKEND: job every 5 minutes.
         1. eBay Browse API item_summary/search: trading card single category, buyingOptions AUCTION, sort endingSoonest, filtered to our watch list
            (players and sets we buy, saved by partners) and to items ending in the next 30 minutes. Uses an app token, no partner login needed.
         2. Card match: title + item specifics (player, year, set, card #, parallel, graded or raw) -> the same card key the price watch uses. Low-confidence matches are skipped, never guessed.
         3. market = same sold-price source as saboPrice(). maxBid = market x (1 − 0.15 fees − 0.30 margin) − $0.75 supplies − shipping we pay.
         4. Deal = current bid + shipping <= maxBid x 0.85 (room to go up) and at least 3 recent sales. Notify everyone once per item, with link and maxBid.
         5. Partner taps "Watching" or "Skip" (saved, so it never alerts again). If we win, the purchase comes in through Bulk add as normal.
       Respect eBay API call limits and terms. No auto-bidding, no sniping tools. */
    const DEALS = [
      ["2018 Prizm Luka Doncic #280 RC Silver", "PSA 9", 110.0, 5.0, 9, 14, [265, 250, 280, 240, 270]],
      [
        "2024 Prizm Caitlin Clark #22 Silver",
        "Raw, looks near mint in photos",
        19.5,
        4.25,
        18,
        7,
        [61, 55, 68, 58, 64],
      ],
      ["2025 Topps Chrome Jackson Holliday #88 RC Refractor", "Raw", 3.5, 1.25, 26, 2, [14, 12.5, 16, 13]],
      [
        "2024-25 Panini Select Victor Wembanyama Concourse Silver #9",
        "Raw, corner wear in photo 3",
        15.0,
        1.32,
        12,
        11,
        [42.5, 38, 44, 35],
      ],
    ];
    const deals = DEALS.map(([t, cond, bid, ship, mins, bids, comps], i) => {
      const m = med(comps),
        maxBid = Math.max(0, m * (1 - FEE - 0.3) - HANDLING - ship),
        id = "d" + i,
        all = bid + ship;
      const hit = inRange(myRule, bid) && all <= maxBid,
        st = myRule.stages.filter((x) => x.via !== "off" && mins <= x.m).sort((a, b) => a.m - b.m)[0];
      return {
        id,
        t,
        cond,
        bid: f2(bid),
        mine: !!(hit && st),
        mineText:
          hit && st
            ? "Your alert: " +
              (st.via === "push" ? "pushed to your phone" : "in-app alert") +
              " at the " +
              st.m +
              "-minute mark"
            : "",
        ship: f2(ship),
        all: f2(all),
        mins: mins + " min",
        bids: bids + " bids",
        market: f2(m),
        n: comps.length + " sold",
        maxBid: f2(maxBid),
        room: f2(Math.max(0, maxBid - bid)),
        hot: mins <= 20,
        good: all <= maxBid * 0.85,
        tag: all <= maxBid * 0.85 ? "Good deal" : all <= maxBid ? "Close to our max" : "Over our max",
        tagBg: all <= maxBid * 0.85 ? "#dcfce7" : all <= maxBid ? "#fff4bf" : "#fee2e2",
        tagFg: all <= maxBid * 0.85 ? "#166534" : all <= maxBid ? "#6b4e00" : "#991b1b",
        watching: !!sb.watch[id],
        notWatching: !sb.watch[id],
        skipped: !!sb.skip[id],
        open: () => this.say("Opens the eBay listing in a new tab. You bid there yourself. Sabo never bids."),
        watch: () => {
          setS({ watch: Object.assign({}, sb.watch, { [id]: true }) });
          this.log("Inventory", "Watching auction: " + t + " (bid " + f2(bid) + ", Sabo max " + f2(maxBid) + ")");
          this.say("Marked as watching. Partners can see you are on it.");
        },
        skip: () => {
          setS({ skip: Object.assign({}, sb.skip, { [id]: true }) });
          this.log("Inventory", "Skipped auction: " + t);
        },
      };
    }).filter((d) => !d.skipped);
    const bv = this.booksVals(s),
      payN = (bv.bkWait || []).length,
      sugN = bv.bkSugCount || 0;
    const tabs = [
      ["home", "Overview", 0],
      ["sell", "Sell on eBay", rows.filter((r) => r.kind === "list" || r.kind === "raise" || r.kind === "drop").length],
      ["deals", "Closing soon", deals.filter((d) => d.good).length],
      ["buy", "Buy check", 0],
      ["ops", "Operations", (sb.drafted ? 0 : 1) + SHIP.filter((x) => !sb.shipped[x[0]]).length],
      ["wn", "Whatnot (later)", 0],
    ];
    return Object.assign(sellVals, {
      isSabo: s.screen === "sabo",
      saboAsOf: "today 7:00 AM",
      saboTabs: tabs.map(([k, l, n]) => ({
        l,
        n: n || "",
        cls: sb.tab === k ? "acctTab acctTabOn" : "acctTab",
        go: () => setS({ tab: k }),
      })),
      sbHome: sb.tab === "home",
      sbOps: sb.tab === "ops",
      ...(() => {
        const sellN = rows.filter((r) => r.kind === "list" || r.kind === "raise" || r.kind === "drop").length,
          dealN = deals.filter((d) => d.good).length,
          shipN = SHIP.filter((x) => !sb.shipped[x[0]]).length;
        const goBk = (tab) => () =>
          this.setState({ screen: "bookkeeping", bk: Object.assign({}, this.state.bk, { tab }) });
        const P = [
          [
            "S",
            "Sales",
            "Jaren lists · eBay",
            "#d7263d",
            sellN,
            sellN === 1 ? "card to list or reprice" : "cards to list or reprice",
            "Watches eBay sold prices for every card we hold and drafts the listing when one is worth listing.",
            "Review cards",
            () => setS({ tab: "sell" }),
          ],
          [
            "A",
            "Acquisitions",
            "Lucas buys",
            "#1f4fd1",
            dealN,
            dealN === 1 ? "deal closing soon" : "deals closing soon",
            "Finds underpriced eBay auctions ending soon and checks asking prices at the table: buy, counter or pass.",
            "See deals",
            () => setS({ tab: "deals" }),
          ],
          [
            "B",
            "Bookkeeping",
            "Jesse approves",
            "#0e7c86",
            payN + sugN,
            "ready for Jesse",
            "Fills payouts, COGS and bank matches in the books. Everything it fills is marked Sabo for review.",
            "Open the books",
            goBk(payN ? "review" : "feeds"),
          ],
          [
            "O",
            "Operations",
            "Everyone",
            "#0a1f44",
            (sb.drafted ? 0 : 1) + shipN,
            "things to do",
            "Plans show days, watches shipping, keeps deadlines, and keeps the company files and mileage log in the Operations hub.",
            "Open operations",
            () => setS({ tab: "ops" }),
          ],
        ];
        const FEED = [
          [
            "A",
            "#1f4fd1",
            "Found 3 auctions ending soon under our max bid",
            "Luka Doncic Prizm Silver PSA 9, Caitlin Clark Prizm Silver, Wembanyama Select Silver",
            "4 min ago",
          ],
          [
            "S",
            "#d7263d",
            "Suggested listing CL-000530 Wembanyama Silver Prizm at $39.99",
            "eBay sold median $40.25, 4 sales",
            "7:00 AM",
          ],
          [
            "S",
            "#d7263d",
            "Suggested listing CL-000413 Kristian Campbell Green /99 at $12.99",
            "eBay sold median $13.25, 4 sales",
            "7:00 AM",
          ],
          [
            "B",
            "#0e7c86",
            "Filled eBay payout MOCK-1218: 5 cards, both journals, bank deposit found",
            "Waiting for Jesse to review and approve",
            "Yesterday",
          ],
          [
            "B",
            "#0e7c86",
            "Matched 4 bank lines to payouts and saved rules",
            "Waiting for one click on Reconcile",
            "Yesterday",
          ],
          [
            "O",
            "#0a1f44",
            "Drafted the Saginaw show to-dos and run sheet",
            "Waiting for a partner to add them",
            "Yesterday",
          ],
          [
            "S",
            "#d7263d",
            "Suggested raising CL-000451 Contenders auto to $159.99",
            "Listed at $145.00, sold median $160.00",
            "Yesterday",
          ],
        ];
        const mine = s.hist
          .filter((h) => /Sabo|eBay at|Buy check|auction/.test(h.text))
          .slice(0, 3)
          .map((h) => ["✓", "#15803d", h.text, h.who + " did this", "Just now"]);
        return {
          sbPillars: P.map(([k, name, who, c, n, nl, what, act, go]) => ({
            k,
            name,
            who,
            c,
            n: String(n),
            nl,
            what,
            act,
            go,
          })),
          sbFeed: mine
            .concat(FEED)
            .slice(0, 8)
            .map(([k, c, t, sub, when]) => ({ k, c, t, s: sub, when })),
          sbStatus: [
            dealN + " deals closing",
            sellN + " cards to list or reprice",
            payN + (payN === 1 ? " payout" : " payouts") + " to review",
            shipN + " to ship",
          ].join(" · "),
        };
      })(),
      sbNudge: () => {
        setS({ nudged: true });
        this.setState({
          notifs: [
            {
              id: "sbj" + Date.now(),
              for: "Jaren",
              icon: "",
              cat: "Sabo",
              when: 0,
              time: "Just now",
              title: "Ship today: " + SHIP.filter((x) => !sb.shipped[x[0]]).length + " sold cards waiting",
              body: s.me + " asked Sabo to remind you. The list is on the Sabo Operations tab.",
              link: { screen: "sabo", sabo: "ops" },
              linkLabel: "Open the ship list",
            },
          ].concat(this.state.notifs),
        });
        this.log("Sales", "Sabo reminded Jaren to ship (asked by " + s.me + ")");
        this.say("Jaren was reminded.");
      },
      sbGoMiles: () => this.setState({ screen: "ops", ops: Object.assign({}, this.state.ops, { tab: "miles" }) }),
      sbGoDocs: () => this.setState({ screen: "ops", ops: Object.assign({}, this.state.ops, { tab: "docs" }) }),
      sbGoOpsHub: (t) => () => this.setState({ screen: "ops", ops: Object.assign({}, this.state.ops, { tab: t }) }),
      sbDeadlines: [
        ["Dec 28", "DBA renewal", "County clerk. Renew the assumed name certificate.", "Jesse", 7],
        [
          "Dec 31",
          "Month end: close and lock December",
          "Reconcile all bank lines, approve payouts, lock the period.",
          "Jesse",
          10,
        ],
        ["Dec 31", "Year-end card count", "Count every card on Hold and Listed; fix differences.", "Jaren", 10],
        [
          "Jan 20",
          "Q4 Michigan sales tax (date to confirm)",
          "Show sales and taxable sales for Oct to Dec.",
          "Jesse",
          30,
        ],
        [
          "Feb 15",
          "Year-end package to Schultz Tax",
          "Reports, mileage log, 1099-Ks and receipts in 6 folders.",
          "Jesse",
          56,
        ],
      ].map(([due, t, sub, who, d], i) => ({
        due,
        t,
        sub,
        who,
        left: d + " days",
        bg: d <= 10 ? "#fee2e2" : d <= 30 ? "#fff4bf" : "#eef0f4",
        fg: d <= 10 ? "#991b1b" : d <= 30 ? "#6b4e00" : "#39415a",
        added: !!sb.dl[i],
        notAdded: !sb.dl[i],
        add: () => {
          const tasks = Object.assign({}, s.tasks, {
            [who]: s.tasks[who].concat([
              {
                id: "dl" + Date.now(),
                text: t + " (" + sub + ")",
                due: { "Dec 28": "2026-12-28", "Dec 31": "2026-12-31", "Jan 20": "2027-01-20", "Feb 15": "2027-02-15" }[
                  due
                ],
              },
            ]),
          });
          this.setState({
            tasks,
            sabo: Object.assign({}, this.state.sabo, { dl: Object.assign({}, sb.dl, { [i]: true }) }),
          });
          this.log("Tasks", "Sabo added deadline checklist to " + who + ": " + t);
          this.say("Added to " + who + "'s to-dos.");
        },
      })),
      sbSell: sb.tab === "sell",
      sbDeals: sb.tab === "deals",
      sbDealRows: deals,
      sbNoDeals: !deals.length,
      sbRulesOpen: sb.rulesOpen,
      sbToggleRules: () => setS({ rulesOpen: !sb.rulesOpen }),
      sbRulesBtn: sb.rulesOpen ? "Close my alert settings" : "🔔 My deal alerts",
      sbRuleWho: s.me,
      sbRuleOn: myRule.on ? "true" : "false",
      sbRuleOnLabel: myRule.on ? "On" : "Off",
      sbRuleToggle: () => setR({ on: !myRule.on }),
      sbRuleMin: myRule.min,
      sbRuleMax: myRule.max,
      sbSetMin: (e) => setR({ min: e.target.value }),
      sbSetMax: (e) => setR({ max: e.target.value }),
      sbStages: myRule.stages.map((x, i) => ({
        m: String(x.m),
        label: x.m + " min before it ends",
        setM: (e) =>
          setR({ stages: myRule.stages.map((y, j) => (j === i ? Object.assign({}, y, { m: +e.target.value }) : y)) }),
        vias: [
          ["app", "In app"],
          ["push", "Push to my phone"],
          ["off", "Off"],
        ].map(([k, l]) => ({
          l,
          on: x.via === k ? "true" : "false",
          cls: x.via === k ? "btn" : "btn2",
          go: () => setR({ stages: myRule.stages.map((y, j) => (j === i ? Object.assign({}, y, { via: k }) : y)) }),
        })),
        canDel: myRule.stages.length > 1,
        del: () => setR({ stages: myRule.stages.filter((y, j) => j !== i) }),
      })),
      sbCanAddStage: myRule.stages.length < 4,
      sbAddStage: () => setR({ stages: myRule.stages.concat([{ m: 5, via: "push" }]) }),
      sbHasPush: myRule.stages.some((x) => x.via === "push"),
      sbDevices: myRule.devices.map((d, k) => ({
        d,
        off: () => {
          setR({ devices: myRule.devices.filter((x, y) => y !== k) });
          this.log("System", s.me + " turned off phone alerts on " + d);
        },
      })),
      sbHasDevice: myRule.devices.length > 0,
      sbNoDevice: !myRule.devices.length,
      sbPushOn: () => {
        const d = s.me + " phone (this device)";
        if (myRule.devices.indexOf(d) >= 0) return this.say("Phone alerts are already on for this device.");
        setR({ devices: myRule.devices.concat([d]) });
        this.log("System", s.me + " turned on phone alerts on " + d);
        this.say('Mock: your phone asked "Allow notifications?" and you tapped Allow. Phone alerts are on.');
      },
      sbPushTest: () => this.say("Mock: a test alert was sent to your phone."),
      sbQFrom: myRule.qFrom,
      sbQTo: myRule.qTo,
      sbSetQFrom: (e) => setR({ qFrom: e.target.value }),
      sbSetQTo: (e) => setR({ qTo: e.target.value }),
      sbSample: sample(
        deals.find((d) => d.mine) ||
          deals[0] || { t: "Card", cond: "Raw", mins: "15 min", bid: "$0", ship: "$0", market: "$0", maxBid: "$0" },
      ),
      sbSaveRule: () => {
        setS({ rulesOpen: false });
        this.log(
          "System",
          s.me +
            " saved Sabo deal alerts: $" +
            (myRule.min || "0") +
            " to $" +
            (myRule.max || "any") +
            ", " +
            myRule.stages.map((x) => x.m + " min " + x.via).join(", ") +
            (myRule.on ? "" : " (off)"),
        );
        this.say("Deal alerts saved.");
      },
      sbRuleSummary: ["Jesse", "Lucas", "Jaren"].map((w) => {
        const r = sb.rules[w];
        return {
          w,
          txt: !r.on
            ? "Off"
            : "$" +
              (r.min || "0") +
              " to $" +
              (r.max || "any") +
              " · " +
              r.stages
                .map((x) => x.m + " min " + (x.via === "push" ? "phone" : x.via === "app" ? "app" : "off"))
                .join(", "),
        };
      }),
      sbBuy: sb.tab === "buy",
      sbWn: sb.tab === "wn",
      sbRows: rows,
      sbTiles: [
        ["Ready to list", rows.filter((r) => r.kind === "list").length, "sold price is 30%+ over cost"],
        [
          "Price to fix",
          rows.filter((r) => r.kind === "raise" || r.kind === "drop").length,
          "listed price is off the market",
        ],
        ["Listed on eBay", cards.filter((c) => c.status === "Listed").length, "live now"],
        ["Listed by Sabo today", Object.keys(s.listedOv).length, "drafted by Sabo, uploaded by a partner"],
      ].map(([k, v, t]) => ({ k, v: String(v), t })),
      sbBuyOpts: BUY.map((b, i) => ({ l: b[0], v: String(i) })),
      sbBuyIdx: String(sb.buy),
      sbSetBuy: (e) => setS({ buy: +e.target.value }),
      sbAsk: sb.ask,
      sbSetAsk: (e) => setS({ ask: e.target.value }),
      sbSnap: () => this.say("Card scanner photo goes here. Sabo matches the card, then fills this in."),
      sbBm: f2(bm),
      sbBn: bc[1].length + " sold",
      sbMaxBuy: f2(maxBuy),
      sbVerdict: verdict,
      sbHasVerdict: !!verdict,
      sbVerdictBg: verdict === "BUY" ? "#dcfce7" : verdict === "PASS" ? "#fee2e2" : "#fff4bf",
      sbVerdictFg: verdict === "BUY" ? "#166534" : verdict === "PASS" ? "#991b1b" : "#6b4e00",
      sbAtAsk: ask ? Math.round(atAsk * 100) + "% margin if we pay " + f2(ask) : "",
      sbBought: sb.bought.map((b) => ({ t: b[0], p: f2(b[1]) })),
      sbHasBought: sb.bought.length > 0,
      sbNoBought: !sb.bought.length,
      sbBoughtTot: f2(sb.bought.reduce((a, b) => a + b[1], 0)),
      sbBuyIt: () => {
        if (!ask) return this.say("Type the asking price first.");
        setS({ bought: sb.bought.concat([[bc[0], ask]]), ask: "" });
        this.log(
          "Inventory",
          "Buy check: bought " + bc[0] + " for " + f2(ask) + " (Sabo said " + verdict + ", max " + f2(maxBuy) + ")",
        );
        this.say("Added to today's show lot. It goes into Bulk add when you are back.");
      },
      sbPass: () => {
        if (!ask) return;
        this.log("Inventory", "Buy check: passed on " + bc[0] + " at " + f2(ask) + " (Sabo said " + verdict + ")");
        setS({ ask: "" });
        this.say("Passed. Logged in History.");
      },
      sbShowRows: showList,
      sbDrafted: sb.drafted,
      sbNotDrafted: !sb.drafted,
      sbTodoPreview: todo.map(([w, t, d]) => ({ w, t, d: d.slice(5).replace("-", "/") })),
      sbDraftTodos: () => {
        const add = {};
        todo.forEach(([w, t, d], i) => {
          add[w] = (add[w] || []).concat([{ id: "sb" + Date.now() + i, text: t, due: d }]);
        });
        const tasks = {};
        Object.keys(s.tasks).forEach((w) => {
          tasks[w] = s.tasks[w].concat(add[w] || []);
        });
        const nn = ["Lucas", "Jaren"].map((w, i) => ({
          id: "sbn" + Date.now() + i,
          for: w,
          icon: "",
          cat: "Sabo",
          when: 0,
          time: "Just now",
          title: "Sabo added your Saginaw show to-dos",
          body: (add[w] || []).length + " to-dos from " + s.me + ". They are on your list on Home.",
          link: { screen: "home" },
          linkLabel: "Open my to-do",
        }));
        this.setState({ tasks, notifs: nn.concat(s.notifs), sabo: Object.assign({}, sb, { drafted: true }) });
        this.log(
          "Tasks",
          "Sabo show-day to-dos added for the Saginaw show (" + todo.length + " to-dos, approved by " + s.me + ")",
        );
        this.say(todo.length + " to-dos added for Jesse, Lucas and Jaren.");
      },
      sbPrint: () => this.say("Run sheet ready to print (mock)."),
      sbShipRows: SHIP.map(([serial, t, ch, sold, by, to]) => ({
        serial,
        t,
        ch,
        sold,
        by,
        to,
        done: !!sb.shipped[serial],
        notDone: !sb.shipped[serial],
        late: by === "Dec 21" && !sb.shipped[serial],
        mark: () => {
          setS({ shipped: Object.assign({}, sb.shipped, { [serial]: true }) });
          this.log("Sales", "Marked shipped: " + serial + " (" + t + ")");
          this.say("Marked shipped. Tracking goes to eBay automatically later.");
        },
      })),
    });
  },
};
