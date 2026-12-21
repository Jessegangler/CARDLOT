// View model for inventory: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

export const inventoryMethods = {
  peekMove(e, show) {
    const wrap = e.currentTarget.closest(".peekWrap");
    if (!wrap) return;
    const pk = wrap.querySelector(".peek");
    const r = wrap.getBoundingClientRect();
    const k = r.width / (wrap.offsetWidth || r.width) || 1;
    const pw = pk.offsetWidth || 93,
      ph = pk.offsetHeight || 131;
    let x = (e.clientX - r.left) / k + 16,
      y = (e.clientY - r.top) / k - ph - 10;
    if (x + pw + 6 > wrap.offsetWidth) x -= pw + 32;
    pk.style.transform = "translate(" + x + "px," + y + "px)";
    if (show !== undefined) pk.style.opacity = show ? "0.55" : "0";
  },

  /** Inventory: cards (mock), lots, add and bulk-add forms, card details, analytics, sales. */
  inventoryVals() {
    const s = this.state;
    const set = (o) => () => this.setState(o);
    const sideDefs = [
      ["dash", "Dashboard"],
      ["db", "Inventory database"],
      ["an", "Inventory analytics"],
      ["lots", "Lot tracker"],
      ["sales", "Sales"],
    ];
    const side = sideDefs.map(([k, l]) => ({ label: l, cls: s.tab === k ? "sp spOn" : "sp", go: set({ tab: k }) }));
    const st = {
      Hold: ["#eef0f4", "#39415a"],
      Listed: ["#dbeafe", "#1e40af"],
      Sold: ["#dcfce7", "#166534"],
      "At grader": ["#ede9fe", "#5b21b6"],
      "Lost / gone": ["#fee2e2", "#991b1b"],
    };
    const gradFor = {
      Baseball: "linear-gradient(160deg,#1f4fd1,#0a1f44)",
      Basketball: "linear-gradient(160deg,#ff7a1a,#d7263d 70%)",
      Football: "linear-gradient(160deg,#2e7d32,#0b3d1a)",
      other: "linear-gradient(160deg,#6b7280,#1f2937)",
    };
    const raw = [
      [
        "CL-000412",
        "Listed",
        "eBay",
        "2025 Topps Chrome - Ben Rice #139 (RC)",
        "Ben Rice",
        "2025",
        "Baseball",
        "Topps Chrome",
        "139",
        "Base",
        "Yes",
        "—",
        "Schultz, Apr 30",
        "04/30/2026",
        "$1.00",
        "$2.99",
        234,
        false,
      ],
      [
        "CL-000413",
        "Hold",
        "Whatnot",
        "2026 Topps Series 1 - Future Stars Kristian Campbell #125 Green Rainbow Foil /99",
        "Kristian Campbell",
        "2026",
        "Baseball",
        "Topps Series 1",
        "125",
        "Green Rainbow Foil",
        "Yes",
        "/99",
        "Schultz, Apr 30",
        "04/30/2026",
        "$2.00",
        "—",
        234,
        false,
      ],
      [
        "CL-000201",
        "Listed",
        "eBay",
        "2025 Topps Finest Cooper Flagg Finishers RC",
        "Cooper Flagg",
        "2025",
        "Basketball",
        "—",
        "—",
        "—",
        "Yes",
        "—",
        "Jaren Basis, Mar 17",
        "03/17/2026",
        "$5.00",
        "$16.99",
        278,
        true,
      ],
      [
        "CL-000530",
        "Hold",
        "Not assigned",
        "Panini Select 2024-25 Victor Wembanyama Spurs Concourse Silver Prizm #9",
        "Victor Wembanyama",
        "2024-25",
        "Basketball",
        "Panini Select",
        "9",
        "Silver Prizm",
        "—",
        "—",
        "Sag Card Show 2, Aug 8",
        "08/08/2026",
        "$12.00",
        "—",
        134,
        true,
      ],
      [
        "CL-000388",
        "At grader",
        "eBay",
        "2009 Bowman Chrome - Matthew Stafford #111 (RC)",
        "Matthew Stafford",
        "2009",
        "Football",
        "Bowman Chrome",
        "111",
        "Base",
        "Yes",
        "—",
        "Curveball, May 21",
        "05/21/2026",
        "$18.00",
        "—",
        213,
        false,
      ],
      [
        "CL-000451",
        "Listed",
        "eBay",
        "20/25 2023 Panini All-Time Contenders Autographs",
        "—",
        "2023",
        "—",
        "—",
        "—",
        "—",
        "—",
        "20/25",
        "Schultz, Apr 30",
        "04/30/2026",
        "$50.00",
        "$145.00",
        234,
        true,
      ],
      [
        "CL-000502",
        "Hold",
        "Vendor booth",
        "2025 Bowman - Paul Skenes #30 Chrome Mojo Refractor",
        "Paul Skenes",
        "2025",
        "Baseball",
        "Bowman",
        "30",
        "Chrome Mojo Refractor",
        "—",
        "—",
        "Schultz, Apr 30",
        "04/30/2026",
        "$1.00",
        "—",
        234,
        false,
      ],
      [
        "CL-000077",
        "Lost / gone",
        "—",
        "2025 Topps Finest Lebron James Oil Spill",
        "Lebron James",
        "2025",
        "Basketball",
        "Topps Finest",
        "—",
        "Oil Spill",
        "—",
        "—",
        "Lucas Basis, Mar 17",
        "03/17/2026",
        "$5.00",
        "—",
        0,
        false,
      ],
    ];
    const cards = raw.concat(s.added).map((r0) => {
      const lo = s.listedOv[r0[0]],
        r = lo ? r0.slice(0, 1).concat(["Listed", "eBay"], r0.slice(3, 15), [lo.price], r0.slice(16)) : r0;
      const c = {
        serial: r[0],
        status: r[1],
        assigned: r[2],
        title: r[3],
        player: r[4],
        year: r[5],
        sport: r[6],
        set: r[7],
        num: r[8],
        par: r[9],
        rc: r[10],
        run: r[11],
        lot: r[12],
        date: r[13],
        cost: r[14],
        listed: r[15],
        days: r[16] ? r[16] + " d" : "—",
        flag: r[17],
        sbg: st[r[1]][0],
        sfg: st[r[1]][1],
      };
      c.photo = r[0] !== "CL-000451" && r[0] !== "CL-000077";
      c.grad = gradFor[r[6]] || gradFor.other;
      c.rcTag = r[10] === "Yes" ? "RC" : "";
      c.land = r[0] === "CL-000502";
      c.w = c.land ? "131px" : "93px";
      c.h = c.land ? "93px" : "131px";
      c.ebayId = lo
        ? "Live (mock ID •••" + r[0].slice(-3) + ")"
        : r[1] === "Listed" && r[2] === "eBay"
          ? "Live (mock ID •••" + r[0].slice(-3) + ")"
          : "—";
      c.open = () => this.setState({ sel: c, ebay: null });
      c.peek = (e) => {
        this.setState({ hov: c.photo ? c.serial : null });
        this.peekMove(e, c.photo);
      };
      return c;
    });
    const lotsRaw = [
      [
        "Schultz, Apr 30",
        "Jesse",
        "118",
        "140",
        "$1,000.00",
        "$642.00",
        "64%",
        "−$358",
        "−36%",
        "234",
        "Not paid back",
        "0,170 100,150 200,128 300,104 400,90 500,82 600,76",
        "64% paid back; $420 still tied up in 140 cards.",
        "$1,000.00",
        "$0 (card cost only)",
        "$781",
        "Not yet",
        "$420",
        "+18%",
      ],
      [
        "Curveball, May 21",
        "Lucas",
        "14",
        "2",
        "$287.20",
        "$356.10",
        "124%",
        "+$68.90",
        "+24%",
        "213",
        "Paid back",
        "0,170 100,120 200,70 300,52 400,48 500,46 600,45",
        "Paid back in 41 days and now +$68.90.",
        "$287.20",
        "$0",
        "$412",
        "Jul 1 (41 days)",
        "$22",
        "+27%",
      ],
      [
        "Sag Card Show 2, Aug 8",
        "Lucas",
        "12",
        "42",
        "$396.50",
        "$188.40",
        "48%",
        "−$208.10",
        "−52%",
        "134",
        "Not paid back",
        "0,170 100,150 200,132 300,118 400,112 500,110 600,109",
        "Still $180 in 40 cards older than 90 days.",
        "$340.00",
        "$56.50 (table fee, mileage)",
        "$219",
        "Not yet",
        "$280",
        "−5%",
      ],
      [
        "Jaren Basis, Mar 17",
        "Jaren",
        "31",
        "15",
        "$310.00",
        "$402.75",
        "130%",
        "+$92.75",
        "+30%",
        "278",
        "Paid back",
        "0,170 100,110 200,62 300,44 400,40 500,39 600,38",
        "Contributed cards have earned back 130% of their value.",
        "$310.00",
        "$0",
        "$468",
        "May 9 (53 days)",
        "$64",
        "+36%",
      ],
    ];
    const lots = lotsRaw.map((r, i) => ({
      name: r[0],
      by: r[1],
      sold: r[2],
      hold: r[3],
      cost: r[4],
      net: r[5],
      pct: r[6],
      pw: Math.min(parseInt(r[6]), 100) + "%",
      profit: r[7],
      ret: r[8],
      days: r[9],
      status: r[10],
      curve: r[11],
      insight: r[12],
      cardcost: r[13],
      extra: r[14],
      gross: r[15],
      be: r[16],
      tied: r[17],
      proj: r[18],
      pick: set({ lot: i }),
    }));
    const steps = [1, 2, 3].map((n) => ({
      label: ["1. Purchase", "2. Cards", "3. Check and save"][n - 1],
      cls: s.step === n ? "sp spOn" : "sp",
      go: set({ step: n }),
    }));
    const bars = (a) => a.map(([l, w, v]) => ({ l, w, v }));
    return {
      side,
      cards,
      lots,
      steps,
      ...(() => {
        const b = s.bulk,
          money = (v) => parseFloat(String(v || "").replace(/[^0-9.]/g, "")) || 0,
          fmt = (n) => "$" + n.toFixed(2);
        const setB = (o) => this.setState({ bulk: Object.assign({}, b, o) });
        const setRow = (id, o) => setB({ rows: b.rows.map((r) => (r.id === id ? Object.assign({}, r, o) : r)) });
        const sum = b.rows.reduce((t, r) => t + money(r.price), 0),
          paid = money(b.paid),
          missing = b.rows.filter((r) => !r.player.trim() || !money(r.price)).length;
        const next = 563 + s.added.length,
          sn = (n) => "CL-" + String(n).padStart(6, "0");
        const nice = (d) => {
          const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
          return d ? M[+d.slice(5, 7) - 1] + " " + +d.slice(8, 10) : "";
        };
        const newRow = (i) => ({ id: "b" + Date.now() + "_" + i, title: "", player: "", price: "" });
        return {
          showBulk: s.bulkOpen,
          hasDraft: b.rows.length > 0,
          bulkCount: b.rows.length,
          bulkName: (b.from || "New batch") + ", " + nice(b.date),
          openBulk: () => this.setState({ bulkOpen: true }),
          closeBulk: () => this.setState({ bulkOpen: false }),
          showPurchase: s.purchaseOpen,
          openPurchase: () => this.setState({ purchaseOpen: true }),
          closePurchase: () => this.setState({ purchaseOpen: false }),
          showShowMode: s.showModeOpen,
          openShowMode: () => this.setState({ showModeOpen: true }),
          closeShowMode: () => this.setState({ showModeOpen: false }),
          sayShowMode: (message) => this.say(message),
          showWhatnot: s.whatnotOpen,
          openWhatnot: () => this.setState({ whatnotOpen: true }),
          closeWhatnot: () => this.setState({ whatnotOpen: false }),
          sayWhatnot: (message) => this.say(message),
          showGrading: s.gradingOpen,
          openGrading: () => this.setState({ gradingOpen: true }),
          closeGrading: () => this.setState({ gradingOpen: false }),
          saveGrading: (count, grader, total) => {
            this.setState({ gradingOpen: false });
            const cards = `${count} card${count === 1 ? "" : "s"}`;
            this.say(`${cards} sent to ${grader}: ${total} added to cost. Draft for Jesse.`);
          },
          showSale: s.saleOpen,
          openSale: () => this.setState({ saleOpen: true }),
          closeSale: () => this.setState({ saleOpen: false }),
          saveSale: (buyer, total) => {
            this.setState({ saleOpen: false });
            this.say(`Sale to ${buyer} saved as a draft: ${total}. Jesse posts it.`);
          },
          showTrade: s.tradeOpen,
          openTrade: () => this.setState({ tradeOpen: true }),
          closeTrade: () => this.setState({ tradeOpen: false }),
          saveTrade: (outCount, inCount) => {
            this.setState({ tradeOpen: false });
            this.say(`Trade saved as a draft: ${outCount} out, ${inCount} in. Jesse posts it.`);
          },
          savePurchase: (cardCount, total, warnings = []) => {
            this.setState({ purchaseOpen: false });
            const cards = `${cardCount} card${cardCount === 1 ? "" : "s"}`;
            const note = warnings.length ? " " + warnings.join(" ") : "";
            this.say(`Purchase saved as a draft: ${cards}, ${total}. Jesse posts it.${note}`);
          },
          showShowCash: s.showCashOpen,
          openShowCash: () => this.setState({ showCashOpen: true }),
          closeShowCash: () => this.setState({ showCashOpen: false }),
          saveShowCash: (what, amount) => {
            this.setState({ showCashOpen: false });
            this.say(`${what} saved as a draft: ${amount}. Jesse posts it.`);
          },
          sayShowCash: (message) => this.say(message),
          bDate: b.date,
          bFrom: b.from,
          bPaid: b.paid,
          bSetDate: (e) => setB({ date: e.target.value }),
          bSetFrom: (e) => setB({ from: e.target.value }),
          bSetPaid: (e) => setB({ paid: e.target.value }),
          bRows: b.rows.map((r, i) => {
            const bad = !r.player.trim() || !money(r.price);
            return {
              n: i + 1,
              title: r.title,
              player: r.player,
              price: r.price,
              bg: bad ? "#fff1f2" : "transparent",
              pBorder: r.player.trim() ? "#cfd4de" : "#d7263d",
              prBorder: money(r.price) ? "#cfd4de" : "#d7263d",
              setTitle: (e) => {
                const v = e.target.value,
                  m = v.match(/-\s*([A-Za-z.' ]+?)\s*#/);
                setRow(r.id, Object.assign({ title: v }, !r.player && m ? { player: m[1].trim() } : {}));
              },
              setPlayer: (e) => setRow(r.id, { player: e.target.value }),
              setPrice: (e) => setRow(r.id, { price: e.target.value }),
              remove: () => setB({ rows: b.rows.filter((x) => x.id !== r.id) }),
            };
          }),
          bAdd: () => setB({ rows: b.rows.concat([newRow(0)]) }),
          bAdd5: () => setB({ rows: b.rows.concat([0, 1, 2, 3, 4].map(newRow)) }),
          bSum: fmt(sum),
          bPaidText: fmt(paid),
          bSumBg: Math.abs(sum - paid) < 0.005 ? "#dcfce7" : "#fdecd3",
          bSumNote:
            Math.abs(sum - paid) < 0.005
              ? "Matches the receipt."
              : sum < paid
                ? fmt(paid - sum) + " not given to a card yet."
                : fmt(sum - paid) + " more than was paid.",
          bReqText: missing ? missing + " card" + (missing > 1 ? "s" : "") + " missing" : "All filled",
          bReqBg: missing ? "#fee2e2" : "#dcfce7",
          bSerials: b.rows.length ? sn(next) + (b.rows.length > 1 ? " to " + sn(next + b.rows.length - 1) : "") : "—",
          bDiscard: () => this.setState({ bulk: { date: "", from: "", paid: "", rows: [] }, bulkOpen: false }),
          bPublish: () => {
            if (!b.rows.length) return this.say("Add at least one card first.");
            if (missing) return this.say("Fill in player and price on the red rows first.");
            if (!b.date || !b.from.trim()) return this.say("Add the purchase date and where it was bought.");
            if (Math.abs(sum - paid) >= 0.005)
              return this.say("Card prices (" + fmt(sum) + ") must add up to the total paid (" + fmt(paid) + ").");
            const d = b.date.slice(5, 7) + "/" + b.date.slice(8, 10) + "/" + b.date.slice(0, 4),
              lot = b.from.trim() + ", " + nice(b.date);
            const rows = b.rows.map((r, i) => [
              sn(next + i),
              "Hold",
              "Not assigned",
              r.title || r.player,
              r.player,
              "—",
              "—",
              "—",
              "—",
              "—",
              "—",
              "—",
              lot,
              d,
              fmt(money(r.price)),
              "—",
              6,
              false,
            ]);
            this.setState({
              added: s.added.concat(rows),
              bulk: { date: "", from: "", paid: "", rows: [] },
              bulkOpen: false,
            });
            this.say(
              rows.length +
                " cards added (" +
                sn(next) +
                (rows.length > 1 ? " to " + sn(next + rows.length - 1) : "") +
                "). One " +
                fmt(paid) +
                " purchase sent to Bookkeeping.",
            );
          },
        };
      })(),
      peekOn: !!s.hov,
      peekC: cards.find((x) => x.serial === s.hov) || cards[0],
      peekMove: (e) => this.peekMove(e),
      peekOff: (e) => {
        const w = e.currentTarget.closest(".peekWrap");
        if (w) w.querySelector(".peek").style.opacity = "0";
        this.setState({ hov: null });
      },
      lot: lots[s.lot],
      isInv: s.screen === "inventory",
      tDash: s.tab === "dash",
      tDb: s.tab === "db",
      tAn: s.tab === "an",
      tLots: s.tab === "lots",
      tSales: s.tab === "sales",
      goDb: set({ tab: "db" }),
      goLots: set({ tab: "lots" }),
      openAdd: set({ add: true, step: 1 }),
      closeAll: set({ add: false, sel: null, editing: false, sportPick: false, ebay: null }),
      showAdd: s.add,
      showCard: !!s.sel,
      sel: s.sel ? cards.find((c) => c.serial === s.sel.serial) || s.sel : cards[0],
      ...(() => {
        const SP = [
          ["Baseball", "⚾"],
          ["Basketball", "🏀"],
          ["Football", "🏈"],
          ["Hockey", "🏒"],
          ["Soccer", "⚽"],
          ["Golf", "⛳"],
          ["Tennis", "🎾"],
          ["Boxing / MMA", "🥊"],
          ["Wrestling", "🤼"],
          ["Racing", "🏁"],
          ["Multi-sport", "🏅"],
          ["No sport", "❔"],
        ];
        const cur = s.sel ? s.sportOv[s.sel.serial] || s.sel.sport : "—";
        const known = SP.find((x) => x[0] === cur);
        const icon = known ? known[1] : "❔",
          label = known ? cur : "No sport";
        return {
          selSport: label === "No sport" ? "—" : label,
          sportIcon: icon,
          sportPickOpen: s.editing && s.sportPick,
          sportAria: "Sport: " + label + (s.editing ? ". Click to change" : ". Unlock edit to change"),
          sportBadgeStyle:
            "width: 48px; height: 48px; border-radius: 999px; font-size: 26px; line-height: 1; cursor: " +
            (s.editing ? "pointer" : "default") +
            "; background: " +
            (label === "No sport" ? "#eef0f4" : "#fff") +
            "; border: 2px " +
            (s.editing ? "dashed #1f4fd1" : "solid var(--line)") +
            "; box-shadow: " +
            (s.editing ? "0 0 0 4px rgba(31,79,209,.15)" : "none"),
          sportClick: () => {
            if (s.editing) this.setState({ sportPick: !s.sportPick });
          },
          sportOpts: SP.map(([l, ic]) => ({
            label: l,
            icon: ic,
            on: l === label ? "true" : "false",
            style:
              "display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 4px; border-radius: 8px; cursor: pointer; border: 2px solid " +
              (l === label ? "#1f4fd1" : "#e1e4ea") +
              "; background: " +
              (l === label ? "#e3eaff" : "#fff") +
              "; color: var(--ink)",
            pick: () =>
              this.setState({
                sportPick: false,
                sportOv: Object.assign({}, s.sportOv, { [s.sel.serial]: l === "No sport" ? "—" : l }),
              }),
          })),
          editLabel: s.editing ? "🔓 Editing · Lock" : "🔒 Edit (unlock)",
          editCls: s.editing ? "btn" : "btn2",
          toggleEdit: () => this.setState({ editing: !s.editing, sportPick: false }),
        };
      })(),
      step1: s.step === 1,
      step2: s.step === 2,
      step3: s.step === 3,
      nextLabel: s.step === 3 ? "Save cards" : "Next",
      nextStep: () => (s.step === 3 ? this.setState({ add: false, step: 1 }) : this.setState({ step: s.step + 1 })),
      tiles: [
        { k: "Cards in stock", v: "327", s: "Hold, Listed, At grader" },
        { k: "Cost in stock", v: "$2,410", s: "what we paid" },
        { k: "Listed value", v: "$4,880", s: "sum of listed prices" },
        { k: "Est. market value", v: "$3,150", s: "on 64 cards with a value" },
        { k: "Listed on eBay", v: "25", s: "Whatnot: 31" },
        { k: "Sold this month", v: "41", s: "$612 sales · $188 profit" },
        { k: "Sell-through, 90 days", v: "22%", s: "sold ÷ available" },
        { k: "Avg days to sell", v: "34", s: "last 90 days" },
      ],
      attn: [
        { t: "Listed 30+ days, not sold", n: "18" },
        { t: "Sabo says list now (see Sabo, Sell on eBay)", n: "3" },
        { t: "On Hold with no Assigned to", n: "112" },
        { t: "Needs review (flagged fields)", n: "206" },
        { t: "At grader longer than expected", n: "1" },
        { t: "Sold, waiting for payout", n: "6" },
        { t: "Sold, not shipped yet", n: "3" },
      ],
      ages: [
        { l: "0-30 d", n: "22", h: "30px" },
        { l: "31-60 d", n: "41", h: "52px" },
        { l: "61-90 d", n: "38", h: "48px" },
        { l: "90+ d", n: "226", h: "120px" },
      ],
      sports: [
        { l: "Baseball", w: "70%", v: "$1,120" },
        { l: "Basketball", w: "48%", v: "$760" },
        { l: "Football", w: "26%", v: "$410" },
        { l: "Other", w: "8%", v: "$120" },
      ],
      recent: cards.slice(0, 4),
      lotsTop: lots.map((l) => ({ name: l.name, ret: l.ret })),
      anTiles: [
        { k: "Cost in stock", v: "$2,410" },
        { k: "Paper profit (valued cards)", v: "+$740" },
        { k: "Days of stock on hand", v: "118" },
        { k: "Stock turns / year", v: "3.1" },
        { k: "% listed", v: "17%" },
        { k: "Lost this year", v: "4 · $35" },
      ],
      panels: [
        {
          t: "1. Where the money is",
          s: "Your top 10 players hold 31% of stock cost. Wembanyama alone is 9%.",
          bars: bars([
            ["Wembanyama", "90%", "$216"],
            ["Cooper Flagg", "70%", "$168"],
            ["Aaron Judge", "52%", "$125"],
          ]),
        },
        {
          t: "2. Aging",
          s: "You have $420 tied up in 63 cards older than 90 days.",
          bars: bars([
            ["0-30 days", "12%", "$90"],
            ["31-90 days", "30%", "$410"],
            ["90+ days", "100%", "$1,910"],
          ]),
        },
        {
          t: "3. Price bands",
          s: "Most stock is under $5. Sabo prices each card from recent eBay sales.",
          bars: bars([
            ["Under $5", "100%", "214"],
            ["$5-20", "40%", "86"],
            ["$20-70", "10%", "21"],
            ["$70+", "3%", "6"],
          ]),
        },
        {
          t: "5. What sells fastest",
          s: "Basketball rookies sell in 12 days on average; football base cards take 61.",
          bars: bars([
            ["Basketball RC", "20%", "12 d"],
            ["Baseball numbered", "45%", "27 d"],
            ["Football base", "100%", "61 d"],
          ]),
        },
        {
          t: "6. Lot payoff",
          s: "2 of 4 lots are paid back. Schultz lot is at 64%.",
          bars: bars([
            ["Jaren Basis", "100%", "130%"],
            ["Curveball", "100%", "124%"],
            ["Schultz", "64%", "64%"],
            ["Sag Show 2", "48%", "48%"],
          ]),
        },
        {
          t: "11. Data quality",
          s: "63% of cards have a sport; 206 cards have flagged fields.",
          bars: bars([
            ["Sport", "63%", "63%"],
            ["Year", "87%", "87%"],
            ["Photo", "12%", "12%"],
          ]),
        },
      ],
      sales: [
        {
          d: "12/14/2026",
          serial: "CL-000233",
          title: "2026 Topps Collector Kit - Shohei Ohtani #MLB-1",
          ch: "eBay",
          p: "$3.99",
          n: "$3.36",
          c: "$1.00",
          pr: "+$2.36",
          days: "51",
        },
        {
          d: "12/10/2026",
          serial: "CL-000146",
          title: "2025 Topps Heritage - Aaron Judge #H25-8",
          ch: "Direct",
          p: "$4.25",
          n: "$3.21",
          c: "$5.00",
          pr: "−$1.79",
          days: "38",
        },
        {
          d: "12/02/2026",
          serial: "CL-000318",
          title: "2022 Bowman - Jackson Chourio #BCP-79 (RC)",
          ch: "eBay",
          p: "$3.00",
          n: "$2.08",
          c: "$2.00",
          pr: "+$0.08",
          days: "101",
        },
        {
          d: "11/28/2026",
          serial: "CL-000091",
          title: "1997 Topps - Sweet Strokes Gary Sheffield #SS13",
          ch: "In person",
          p: "$2.49",
          n: "$2.49",
          c: "$1.00",
          pr: "+$1.49",
          days: "64",
        },
      ],
    };
  },
};
