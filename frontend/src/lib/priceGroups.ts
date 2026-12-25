// The price groups that Performance and Inventory analytics split cards into, kept in one place (#494). A card is in a
// group when its price, in cents, is at least `from` and under `to`.

export const PRICE_GROUPS = [
  { label: "Under $5", from: 0, to: 500 },
  { label: "$5 to $20", from: 500, to: 2000 },
  { label: "$20 to $70", from: 2000, to: 7000 },
  { label: "$70 and up", from: 7000, to: Infinity },
];
