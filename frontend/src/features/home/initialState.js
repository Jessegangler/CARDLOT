// Home: each partner's to-do list and the sticky-note board (mock).
// Ported from the clickable mockup. Field names are kept so the view model keeps working.

/** @param {import('../../app/appLogic.js').AppLogic} _logic */
export function homeInitialState(_logic) {
  return {
    tasks: {
      Jesse: [
        { id: "t1", text: "Upload eBay payout CSV", due: "2026-12-22" },
        { id: "t2", text: "Edit the Whatnot video", due: "2026-12-28" },
        { id: "t3", text: "Call the bank about the fee", due: "2026-12-18" },
      ],
      Jaren: [
        { id: "t4", text: "List 6 cards assigned to eBay", due: "2026-12-21" },
        { id: "t5", text: "Ship 3 sold cards", due: "2026-12-20" },
        { id: "t6", text: "Monthly spot check: 20 cards", due: "2026-12-31" },
      ],
      Lucas: [
        { id: "t7", text: "12 cards need review", due: "2026-12-23" },
        { id: "t8", text: "Plan the next card show", due: "2027-01-05" },
      ],
    },
    // Made-up recent sales for the Recent sales box until GET /api/sales/recent exists. Cents.
    recentSales: [
      {
        date: "2026-12-20",
        sport: "Basketball",
        channel: "ebay",
        title: "2023 Prizm Victor Wembanyama Silver RC",
        price: 18500,
        net: 16050,
        cost: 9200,
      },
      {
        date: "2026-12-18",
        sport: "Baseball",
        channel: "whatnot",
        title: "2025 Topps Chrome Ben Rice RC",
        price: 1400,
        net: 1190,
        cost: 400,
      },
      {
        date: "2026-12-17",
        sport: "Baseball",
        channel: "show",
        title: "2024 Bowman Chrome Paul Skenes",
        price: 4000,
        net: 4000,
        cost: 2500,
      },
      {
        date: "2026-12-15",
        sport: "Baseball",
        channel: "ebay",
        title: "2022 Topps Aaron Judge Gold /2022",
        price: 2299,
        net: 1951,
        cost: 1500,
      },
      {
        date: "2026-12-12",
        sport: "Basketball",
        channel: "direct",
        title: "2025 Finest Cooper Flagg Refractor",
        price: 7500,
        net: 7275,
        cost: 5000,
      },
      {
        date: "2026-12-10",
        sport: "Football",
        channel: "whatnot",
        title: "2024 Select Drake Maye RC",
        price: 600,
        net: 510,
        cost: 700,
      },
    ],
    /** The recap whose sticky note was clicked and who is watching it ({period, viewer}), until Performance has opened it. */
    recapToOpen: null,
    notes: [
      {
        id: "n1",
        to: "Lucas",
        from: "Jesse",
        text: "You forgot to update inventory from our last purchase (Dec 14 show).",
        x: 24,
        y: 22,
        rot: -2,
      },
      { id: "n2", to: "Jaren", from: "Lucas", text: "Wemby sold! Ship it by Monday.", x: 60, y: 40, rot: 3 },
      { id: "n3", to: "Lucas", from: "Jaren", text: "Need more top loaders", x: 46, y: 70, rot: 4 },
    ],
  };
}
