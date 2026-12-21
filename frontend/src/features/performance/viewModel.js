// View model for performance: turns state into the values and handlers the views render.
// Ported from the clickable mockup; every "BACKEND" note says which API call replaces the mock data.
// Methods run with `this` = the AppLogic instance (state, setState, log, say).

export const performanceMethods = {
  perfData() {
    if (this._sales) return this._sales;
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const P = [
      ["Ben Rice", "Baseball", "Yankees", "2025 Topps Chrome"],
      ["Paul Skenes", "Baseball", "Pirates", "2025 Bowman"],
      ["Kristian Campbell", "Baseball", "Red Sox", "2026 Topps Series 1"],
      ["Jackson Holliday", "Baseball", "Orioles", "2025 Topps Chrome"],
      ["Cooper Flagg", "Basketball", "Mavericks", "2025 Topps Finest"],
      ["Victor Wembanyama", "Basketball", "Spurs", "2024-25 Panini Select"],
      ["LeBron James", "Basketball", "Lakers", "2025 Topps Finest"],
      ["Caitlin Clark", "Basketball", "Fever", "2024 Prizm"],
      ["Matthew Stafford", "Football", "Rams", "2009 Bowman Chrome"],
      ["CJ Stroud", "Football", "Texans", "2023 Donruss Optic"],
      ["Connor Bedard", "Hockey", "Blackhawks", "2023 Upper Deck"],
    ];
    const L = [
      "Schultz, Apr 30",
      "Sag Card Show 2, Aug 8",
      "Jaren Basis, Mar 17",
      "Curveball, May 21",
      "Lucas Basis, Mar 17",
    ];
    const counts = [7, 9, 8, 11, 12, 14],
      out = [];
    let n = 0;
    counts.forEach((cnt, i) => {
      const m = 6 + i;
      for (let j = 0; j < cnt; j++) {
        const p = P[Math.floor(rnd() * P.length)],
          r = rnd(),
          ch = r < 0.55 ? "eBay" : r < 0.9 ? "Whatnot" : "Direct";
        const price = Math.round((5 + Math.pow(rnd(), 2.2) * 190 + (p[1] === "Basketball" ? 15 : 0)) * 100) / 100;
        const fees = ch === "eBay" ? price * 0.136 + 0.4 + 1 : ch === "Whatnot" ? price * 0.109 + 0.3 + 1 : 0;
        const cost = Math.round(price * (0.2 + rnd() * 0.5) * 100) / 100;
        out.push({
          id: "s" + n++,
          m,
          day: 1 + Math.floor(rnd() * 28),
          player: p[0],
          sport: p[1],
          team: p[2],
          title: p[3] + " - " + p[0],
          lot: L[Math.floor(rnd() * L.length)],
          ch,
          price,
          fees: Math.round(fees * 100) / 100,
          cost,
          profit: Math.round((price - fees - cost) * 100) / 100,
          days: 5 + Math.floor(rnd() * 120),
        });
      }
    });
    this._sales = out;
    return out;
  },

  perfVals(s) {
    const all = this.perfData(),
      pf = s.perf,
      set = (o) => this.setState({ perf: Object.assign({}, pf, o) });
    const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const money = (v) =>
      (v < 0 ? "−$" : "$") +
      Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    const money2 = (v) => (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2);
    const PER = {
      30: [[11], [10], "last 30 days", "vs Nov"],
      90: [[9, 10, 11], [6, 7, 8], "last 90 days", "vs the 90 days before"],
      ytd: [[6, 7, 8, 9, 10, 11], null, "this year", ""],
    };
    const per = PER[pf.period];
    const pass = (x) =>
      (!pf.lot || x.lot === pf.lot) && (!pf.ch || x.ch === pf.ch) && (!pf.sport || x.sport === pf.sport);
    const fl = all.filter(pass),
      cur = fl.filter((x) => per[0].indexOf(x.m) >= 0),
      prev = per[1] ? fl.filter((x) => per[1].indexOf(x.m) >= 0) : null;
    const sum = (a, k) => a.reduce((t, x) => t + x[k], 0);
    const metricOf = (a, k) =>
      k === "tx"
        ? a.length
        : k === "margin"
          ? sum(a, "price")
            ? (sum(a, "profit") / sum(a, "price")) * 100
            : 0
          : k === "avg"
            ? a.length
              ? sum(a, "profit") / a.length
              : 0
            : k === "days"
              ? a.length
                ? sum(a, "days") / a.length
                : 0
              : sum(a, k === "sales" ? "price" : k);
    const fmtK = (k, v) =>
      k === "tx"
        ? String(Math.round(v))
        : k === "margin"
          ? Math.round(v) + "%"
          : k === "days"
            ? Math.round(v) + " d"
            : k === "avg"
              ? money2(v)
              : money(v);
    const KP = [
      ["sales", "Sales", "gross sold price"],
      ["profit", "Net profit", "after fees, shipping and card cost"],
      ["tx", "Transactions", "cards sold"],
      ["avg", "Profit per sale", "average"],
      ["margin", "Profit margin", "profit ÷ sales"],
      ["days", "Days to sell", "average time held"],
      ["fees", "Fees paid", "eBay, Whatnot, shipping"],
    ];
    const chartable = { sales: 1, profit: 1, tx: 1, fees: 1 };
    const pKpis = KP.map(([k, l, hint]) => {
      const v = metricOf(cur, k),
        pv = prev ? metricOf(prev, k) : null;
      let d,
        dc = "#5b6478";
      if (pv !== null) {
        const ch = pv ? ((v - pv) / Math.abs(pv)) * 100 : 0,
          good = k === "days" || k === "fees" ? ch <= 0 : ch >= 0;
        d =
          k === "margin"
            ? (v - pv >= 0 ? "▲ " : "▼ ") + Math.abs(Math.round(v - pv)) + " pts " + per[3]
            : (ch >= 0 ? "▲ " : "▼ ") + Math.abs(Math.round(ch)) + "% " + per[3];
        dc = good ? "#15803d" : "#d7263d";
      } else d = "Mock data starts in July";
      const on = pf.metric === k;
      return {
        l: l.toUpperCase(),
        v: fmtK(k, v),
        d,
        dc,
        hint: chartable[k] ? hint + " · click to chart" : hint,
        on: on ? "true" : "false",
        go: () => chartable[k] && set({ metric: k, month: null, picks: [] }),
        style:
          "text-align: left; background: " +
          (on ? "#e3eaff" : "#fff") +
          "; border: 2px solid " +
          (on ? "#1f4fd1" : "#e1e4ea") +
          "; border-radius: 12px; padding: 12px; cursor: " +
          (chartable[k] ? "pointer" : "default") +
          "; font-family: Inter, sans-serif; box-shadow: " +
          (on ? "0 8px 18px rgba(31,79,209,.18)" : "none") +
          "; transition: all .15s",
      };
    });
    const mk = pf.metric,
      val = (x) => (mk === "tx" ? 1 : mk === "sales" ? x.price : x[mk]);
    const months = [6, 7, 8, 9, 10, 11],
      totals = months.map((m) => fl.filter((x) => x.m === m).reduce((t, x) => t + val(x), 0)),
      max = Math.max.apply(null, totals.map(Math.abs)) || 1;
    const lit = pf.hov ? [pf.hov] : pf.picks;
    const pBars = months.map((m, i) => {
      const inPer = per[0].indexOf(m) >= 0,
        sel = pf.month === m;
      const share =
        sel && lit.length
          ? fl.filter((x) => lit.indexOf(x.id) >= 0 && x.m === m).reduce((t, x) => t + val(x), 0) / (totals[i] || 1)
          : 0;
      return {
        m: MN[m],
        v: fmtK(mk, totals[i]),
        h: Math.max(3, (Math.abs(totals[i]) / max) * 190) + "px",
        hl: Math.round(Math.min(1, share) * 100) + "%",
        bg: sel ? "#d7263d" : inPer ? "#1f4fd1" : "#b9c6ea",
        shadow: sel ? "0 0 0 3px #fff, 0 0 0 5px #d7263d" : "none",
        lc: sel ? "#d7263d" : "#0a1f44",
        aria: MN[m] + " " + fmtK(mk, totals[i]),
        go: () => set({ month: sel ? null : m, picks: [], hov: null }),
      };
    });
    const GR = {
      Baseball: "linear-gradient(160deg,#1f4fd1,#0a1f44)",
      Basketball: "linear-gradient(160deg,#ff7a1a,#d7263d 70%)",
      Football: "linear-gradient(160deg,#2e7d32,#0b3d1a)",
      Hockey: "linear-gradient(160deg,#9ca3af,#1f2937)",
    };
    const mSales = pf.month === null ? [] : fl.filter((x) => x.m === pf.month).sort((a, b) => val(b) - val(a));
    const mTot = mSales.reduce((t, x) => t + val(x), 0) || 1;
    const pRows = mSales.map((x) => {
      const picked = pf.picks.indexOf(x.id) >= 0,
        hov = pf.hov === x.id;
      return {
        title: x.title,
        date: MN[x.m] + " " + x.day,
        ch: x.ch,
        lot: x.lot,
        grad: GR[x.sport],
        main: mk === "tx" ? money2(x.price) : fmtK(mk, val(x)),
        sub:
          mk === "tx"
            ? "profit " + money2(x.profit)
            : Math.round((val(x) / mTot) * 100) + "% of the month · profit " + money2(x.profit),
        bg: hov ? "#fff4bf" : picked ? "#fffbe8" : "transparent",
        enter: () => set({ hov: x.id }),
        leave: () => set({ hov: null }),
        pick: () => set({ picks: picked ? pf.picks.filter((y) => y !== x.id) : pf.picks.concat([x.id]) }),
      };
    });
    const pickS = mSales.filter((x) => pf.picks.indexOf(x.id) >= 0);
    const pPickText = pickS.length
      ? pickS.length +
        " picked: " +
        money2(sum(pickS, "price")) +
        " sales, " +
        money2(sum(pickS, "profit")) +
        " profit, " +
        Math.round((pickS.reduce((t, x) => t + val(x), 0) / mTot) * 100) +
        "% of " +
        MN[pf.month] +
        "'s " +
        (mk === "tx" ? "transactions" : mk) +
        "."
      : "";
    // donut
    const DIM = { sport: "Sport", team: "Team", ch: "Channel", lot: "Lot" },
      COL = ["#1f4fd1", "#d7263d", "#f5b301", "#1f9d55", "#0e7c86", "#7c3aed", "#0a1f44", "#9aa3b8"];
    const groups = {};
    cur.forEach((x) => {
      groups[x[pf.dim]] = (groups[x[pf.dim]] || 0) + Math.max(0, val(x));
    });
    let gl = Object.keys(groups)
      .map((k) => [k, groups[k]])
      .sort((a, b) => b[1] - a[1]);
    if (gl.length > 7) {
      const rest = gl.slice(6).reduce((t, g) => t + g[1], 0);
      gl = gl.slice(0, 6).concat([["Other", rest]]);
    }
    const gt = gl.reduce((t, g) => t + g[1], 0) || 1;
    let ang = -Math.PI / 2;
    const arc = (a0, a1) => {
      const R = 100,
        r = 62,
        cx = 110,
        cy = 110,
        big = a1 - a0 > Math.PI ? 1 : 0,
        p = (rad, a) => (cx + rad * Math.cos(a)).toFixed(2) + " " + (cy + rad * Math.sin(a)).toFixed(2);
      return (
        "M " +
        p(R, a0) +
        " A " +
        R +
        " " +
        R +
        " 0 " +
        big +
        " 1 " +
        p(R, a1) +
        " L " +
        p(r, a1) +
        " A " +
        r +
        " " +
        r +
        " 0 " +
        big +
        " 0 " +
        p(r, a0) +
        " Z"
      );
    };
    const fKey = { sport: "sport", ch: "ch", lot: "lot" }[pf.dim];
    const pSlices = gl.map(([k, v], i) => {
      const a0 = ang,
        a1 = ang + Math.max(0.0001, (v / gt) * Math.PI * 2 - 0.0001);
      ang = a1;
      const hv = pf.slice === k;
      return {
        d: arc(a0, a1),
        c: COL[i % COL.length],
        l: k,
        pct: Math.round((v / gt) * 100) + "%",
        op: pf.slice && !hv ? "0.35" : "1",
        rowBg: hv ? "#eef3ff" : "transparent",
        enter: () => set({ slice: k }),
        leave: () => set({ slice: null }),
        go: () => {
          if (fKey && k !== "Other") set({ [fKey]: pf[fKey] === k ? null : k, month: null, picks: [], slice: null });
        },
      };
    });
    const hs = gl.find((g) => g[0] === pf.slice);
    // insights
    const bySport = {};
    cur.forEach((x) => {
      const b = bySport[x.sport] || (bySport[x.sport] = { n: 0, p: 0 });
      b.n++;
      b.p += x.profit;
    });
    const tp = sum(cur, "profit") || 1,
      best = Object.keys(bySport).sort((a, b) => bySport[b].p / bySport[b].n - bySport[a].p / bySport[a].n)[0];
    const pInsight = best
      ? best +
        " brings in " +
        Math.round((bySport[best].p / tp) * 100) +
        "% of profit from " +
        Math.round((bySport[best].n / (cur.length || 1)) * 100) +
        "% of the cards sold (" +
        money2(bySport[best].p / bySport[best].n) +
        " profit per card). Whatnot sales average " +
        money2(
          metricOf(
            cur.filter((x) => x.ch === "Whatnot"),
            "avg",
          ),
        ) +
        " profit vs " +
        money2(
          metricOf(
            cur.filter((x) => x.ch === "eBay"),
            "avg",
          ),
        ) +
        " on eBay."
      : "No sales match these filters.";
    // fees
    const ef = cur.filter((x) => x.ch === "eBay"),
      wf = cur.filter((x) => x.ch !== "eBay" && x.ch !== "Direct");
    const ship = cur.filter((x) => x.ch !== "Direct").length * 1;
    const scale = per[0].length / 6;
    const FE = [
      ["eBay fees", sum(ef, "fees") - ef.length, "#1f4fd1", "Final value fee 13.6% plus $0.40 per order."],
      ["Whatnot fees", sum(wf, "fees") - wf.length, "#d7263d", "Commission 8% plus 2.9% + $0.30 processing."],
      ["Shipping and postage", ship, "#0e7c86", "Mostly $1 plain-envelope shipping."],
      ["Card show tables", 120 * scale, "#f5b301", "Expense entered in Bookkeeping."],
      ["Supplies (sleeves, top loaders)", 84 * scale, "#1f9d55", "Expense entered in Bookkeeping."],
      ["Mileage", 96.6 * scale, "#7c3aed", "From the mileage log, at the IRS rate."],
    ];
    const feMax =
      Math.max.apply(
        null,
        FE.map((f) => f[1]),
      ) || 1;
    const pFees = FE.map(([l, v, c, note]) => {
      const open = pf.fee === l;
      return {
        l,
        v: money2(v),
        c,
        w: Math.round((v / feMax) * 100) + "%",
        arrow: open ? "▾" : "▸",
        open,
        note,
        go: () => set({ fee: open ? null : l }),
        months: per[0].map((m, i) => ({ t: MN[m] + " " + money2((v / per[0].length) * (0.8 + ((i * 37) % 5) / 10)) })),
      };
    });
    const feeTot = FE.reduce((t, f) => t + f[1], 0);
    // attention
    const dec = all.filter((x) => x.m === 11),
      decSales = sum(dec, "price");
    const note = (to, text) => () => {
      this.setState({
        notes: s.notes.concat([
          {
            id: "n" + Date.now(),
            to,
            from: "CARDLOT",
            text,
            x: 30 + Math.random() * 60,
            y: 20 + Math.random() * 40,
            rot: Math.round(Math.random() * 6 - 3),
          },
        ]),
      });
      this.say("Sticky note sent to " + to + "'s board on Home.");
    };
    const pAttn = [
      {
        t: "December sales are behind quota.",
        s: money(decSales) + " of the $1,500 goal with 11 days left (" + money(1500 - decSales) + " to go).",
        auto: "Sticky note goes to Lucas on Dec 24 if still behind",
        btn: "Send note now",
        go: note("Lucas", "December is " + money(1500 - decSales) + " behind the $1,500 quota. Plan a push."),
      },
      {
        t: "14 listed cards have no sale in 30+ days.",
        s: "$212 of cost sitting on eBay. Consider a price drop or moving them to Whatnot.",
        auto: "Sticky note goes to Jaren in 3 days",
        btn: "Send note now",
        go: note("Jaren", "14 cards listed 30+ days with no sale. Reprice or move to Whatnot."),
      },
      {
        t: "Schultz lot is only 64% paid back.",
        s: "$358 still to recover from 140 unsold cards.",
        auto: "Reminder in the monthly review",
        btn: "Open lot tracker",
        go: () => this.setState({ screen: "inventory", tab: "lots" }),
      },
      {
        t: "Whatnot fees up 18% vs November.",
        s: "More streams, but profit per sale fell.",
        auto: "No automatic note",
        btn: "Filter to Whatnot",
        go: () => set({ ch: "Whatnot", month: null, picks: [] }),
      },
    ];
    const chip = (on) =>
      "border: 2px solid var(--ink); border-radius: 999px; padding: 5px 12px; font: 700 12px Inter; cursor: pointer; min-height: 32px; background: " +
      (on ? "var(--ink)" : "var(--card)") +
      "; color: " +
      (on ? "var(--page)" : "var(--ink)");
    const chips = (key, list) =>
      [["All", null]].concat(list.map((v) => [v, v])).map(([l, v]) => ({
        l,
        on: pf[key] === v ? "true" : "false",
        style: chip(pf[key] === v),
        go: () => set({ [key]: v, month: null, picks: [], hov: null }),
      }));
    const ft = [pf.lot, pf.ch, pf.sport].filter(Boolean);
    return {
      isPerf: s.screen === "performance",
      pPeriodName: per[2],
      pPeriods: [
        ["30", "30 days"],
        ["90", "90 days"],
        ["ytd", "Year to date"],
      ].map(([k, l]) => ({ l, cls: pf.period === k ? "btn" : "btn2", go: () => set({ period: k }) })),
      pLotChips: chips("lot", [
        "Schultz, Apr 30",
        "Sag Card Show 2, Aug 8",
        "Jaren Basis, Mar 17",
        "Curveball, May 21",
        "Lucas Basis, Mar 17",
      ]),
      pChChips: chips("ch", ["eBay", "Whatnot", "Direct"]),
      pSpChips: chips("sport", ["Baseball", "Basketball", "Football", "Hockey"]),
      pFiltered: ft.length > 0,
      pFilterText: ft.join(" · "),
      pClear: () => set({ lot: null, ch: null, sport: null, month: null, picks: [] }),
      pKpis,
      pInsight,
      pChartTitle: { sales: "Sales", profit: "Net profit", tx: "Transactions", fees: "Fees" }[mk],
      pBars,
      pDrawer: pf.month !== null,
      pDrawerTitle:
        pf.month !== null
          ? MN[pf.month] + ": " + mSales.length + " sales · " + fmtK(mk, totals[months.indexOf(pf.month)])
          : "",
      pRows,
      pPickText,
      pDims: Object.keys(DIM).map((k) => ({
        l: DIM[k],
        on: pf.dim === k ? "true" : "false",
        style: chip(pf.dim === k),
        go: () => set({ dim: k, slice: null }),
      })),
      pSlices,
      pCenterL: hs ? hs[0] : "TOTAL",
      pCenterV: fmtK(mk === "tx" ? "tx" : "sales", hs ? hs[1] : gt),
      pCenterP: hs ? Math.round((hs[1] / gt) * 100) + "%" : per[2],
      pDimHint: fKey ? "Click a slice to filter the whole page by it." : "Hover a slice to see its share.",
      pAttn,
      pAttnCount: pAttn.length,
      pFees,
      pFeeTotal: money2(feeTot),
      pFeeNote:
        money2(feeTot) +
        " is " +
        Math.round((feeTot / (sum(cur, "price") || 1)) * 100) +
        "% of sales. Click a row for the month-by-month.",
      pExt: [
        ["eBay", "Impressions", "240,000", "▲ 4% vs Nov", "#1f4fd1", "#16a34a"],
        ["eBay", "Click-through", "1.2%", "▼ 0.2 pts", "#1f4fd1", "#d7263d"],
        ["Whatnot", "Avg viewers", "38", "▲ 12%", "#d7263d", "#16a34a"],
        ["Whatnot", "Followers", "412", "▲ 31 this month", "#d7263d", "#16a34a"],
        ["YouTube", "Views", "2,590", "▲ 1,005 last video", "#0a1f44", "#16a34a"],
        ["YouTube", "Subscribers", "186", "▲ 9", "#0a1f44", "#16a34a"],
      ].map(([src, l, v, d, c, dc]) => ({ src, l, v, d, c, dc })),
    };
  },
};
