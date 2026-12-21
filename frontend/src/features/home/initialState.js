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
