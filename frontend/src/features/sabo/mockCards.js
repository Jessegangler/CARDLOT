// Sabo's made-up cards and the card details screen they open. The Inventory section shows the real cards; these stay
// until Sabo's own screens read the server.
// Methods run with `this` = the AppLogic instance (state, setState).

export const saboCardMethods = {
  saboCards() {
    const s = this.state;
    const st = {
      Hold: ["#eef0f4", "#39415a"],
      Listed: ["#dbeafe", "#1e40af"],
      Sold: ["#dcfce7", "#166534"],
      "At grader": ["#ede9fe", "#5b21b6"],
      "Lost / gone": ["#fee2e2", "#991b1b"],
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
    const cards = raw.map((r0) => {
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
      c.ebayId = lo
        ? "Live (mock ID •••" + r[0].slice(-3) + ")"
        : r[1] === "Listed" && r[2] === "eBay"
          ? "Live (mock ID •••" + r[0].slice(-3) + ")"
          : "—";
      c.open = () => this.setState({ sel: c, ebay: null });
      return c;
    });
    return cards;
  },

  /** The made-up card details screen: the open card, its sport picker and the edit lock. */
  saboCardVals(cards) {
    const s = this.state;
    return {
      showCard: !!s.sel,
      sel: s.sel ? cards.find((c) => c.serial === s.sel.serial) || s.sel : cards[0],
      closeAll: () => this.setState({ sel: null, editing: false, sportPick: false, ebay: null }),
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
          closeSportPick: () => this.setState({ sportPick: false }),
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
    };
  },
};
