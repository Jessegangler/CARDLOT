// Demo bookkeeping history for the Bookkeeping screens until they read the real API.
// MADE-UP DATA: amounts follow the flowchart's B10 test cases; every ID, payout number and
// contact is fake. Real Xero history is loaded at runtime by the backend importer, never
// committed to the repo.
//
// XJR = Journal Report rows: [journalId, date, narration, postedDate, postedBy, [[code, account, debit, credit], ...]], newest first.
// XAT = Account Transactions, built from XJR: [{ n: account, o: opening balance, r: [[date, contact, description, reference, debit, credit, related account], ...] }].

const BANK = ["", "JLJCARDLOT LLC"];
const L = (acct, debit, credit) => [acct[0], acct[1], debit, credit];
const A = {
  bank: BANK,
  cash: ["1280", "Cash-on-Hand"],
  inv: ["1290", "Card Inventory"],
  sales: ["4000", "Sale of Goods"],
  ship: ["4110", "eBay Shipping Income"],
  cogs: ["5000", "Cost of Goods Sold"],
  post: ["5300", "Shipping & Postage Expense"],
  fees: ["6041", "eBay Selling Fees"],
  holds: ["6045", "eBay Holds & Reserves"],
  tax: ["6391", "Taxes - Sales Tax Paid on Purchase"],
  subs: ["6110", "Dues and Subscriptions"],
  cap1: ["3100", "Capital Account - Jesse Gangler"],
  cap2: ["3110", "Capital Account - Lucas Shook"],
  cap3: ["3120", "Capital Account - Jaren Sposato"],
};
const J = (id, date, narration, contact, lines) => ({ id, date, narration, contact, lines });

const journals = [
  J(14, "2026-12-15", "eBay Payout MOCK-7001", "eBay", [
    L(A.bank, 41.03, 0),
    L(A.sales, 0, 50.0),
    L(A.ship, 0, 5.63),
    L(A.fees, 8.19, 0),
    L(A.post, 6.41, 0),
  ]),
  J(13, "2026-12-15", "COGS - eBay payout MOCK-7001", "eBay", [L(A.cogs, 50.0, 0), L(A.inv, 0, 50.0)]),
  J(12, "2026-12-07", "Xero subscription", "Xero", [L(A.subs, 59.0, 0), L(A.bank, 0, 59.0)]),
  J(11, "2026-11-01", "Refund charged to bank, order MOCK-ORDER-3", "eBay", [
    L(A.sales, 25.0, 0),
    L(A.ship, 5.5, 0),
    L(A.fees, 0, 4.4),
    L(A.bank, 0, 26.1),
  ]),
  J(10, "2026-11-01", "Card returned to inventory, order MOCK-ORDER-3", "eBay", [
    L(A.inv, 15.0, 0),
    L(A.cogs, 0, 15.0),
  ]),
  J(9, "2026-08-08", "Unused show cash returned, Saginaw card show", "", [L(A.bank, 660.0, 0), L(A.cash, 0, 660.0)]),
  J(8, "2026-08-08", "Cards bought with show cash, Saginaw card show", "Card show vendors", [
    L(A.inv, 340.0, 0),
    L(A.cash, 0, 340.0),
  ]),
  J(7, "2026-08-08", "Cash withdrawal for Saginaw card show", "", [L(A.cash, 1000.0, 0), L(A.bank, 0, 1000.0)]),
  J(6, "2026-05-21", "Trade-in at a local card store", "Local card store", [
    L(A.sales, 0, 160.0),
    L(A.cogs, 75.5, 0),
    L(A.inv, 0, 75.5),
    L(A.inv, 287.2, 0),
    L(A.bank, 0, 127.2),
  ]),
  J(5, "2026-05-14", "Reversed: eBay hold released - Reversal of ID 4", "eBay", [
    L(A.holds, 0, 20.74),
    L(A.bank, 20.74, 0),
  ]),
  J(4, "2026-05-10", "eBay hold, case MOCK-CASE-1", "eBay", [L(A.holds, 20.74, 0), L(A.bank, 0, 20.74)]),
  J(3, "2026-05-06", "eBay purchase, order MOCK-ORDER-1", "eBay seller", [
    L(A.inv, 46.99, 0),
    L(A.post, 6.0, 0),
    L(A.tax, 2.82, 0),
    L(A.bank, 0, 55.81),
  ]),
  J(2, "2026-03-17", "Start-up cards contributed by partners", "Partners", [
    L(A.inv, 1500.0, 0),
    L(A.cap1, 0, 500.0),
    L(A.cap2, 0, 500.0),
    L(A.cap3, 0, 500.0),
  ]),
  J(1, "2026-03-17", "Partner cash contributions", "Partners", [
    L(A.bank, 3000.0, 0),
    L(A.cap1, 0, 1000.0),
    L(A.cap2, 0, 1000.0),
    L(A.cap3, 0, 1000.0),
  ]),
];

export const XJR = journals.map((j) => [j.id, j.date, j.narration, "2026-12-19", "Demo data", j.lines]);

const label = (code, name) => (code ? code + " - " + name : name);
const groups = new Map();
for (const j of [...journals].reverse()) {
  for (const [code, name, debit, credit] of j.lines) {
    const key = label(code, name);
    if (!groups.has(key)) groups.set(key, []);
    const related = [
      ...new Set(j.lines.filter((l) => l[0] !== code || l[1] !== name).map((l) => label(l[0], l[1]))),
    ].join(", ");
    groups.get(key).push([j.date, j.contact, j.narration, "", debit, credit, related]);
  }
}
export const XAT = [...groups.entries()]
  .sort(([a], [b]) => (a.startsWith(" ") || !/^\d/.test(a) ? "0" : a).localeCompare(!/^\d/.test(b) ? "0" : b))
  .map(([n, r]) => ({ n, o: 0, r }));

const CREDIT_NORMAL = new Set([
  "Revenue",
  "Other Income",
  "Sales",
  "Equity",
  "Retained Earnings",
  "Current Liability",
  "Non-current Liability",
  "Liability",
  "Accounts Payable",
  "Sales Tax",
  "Unpaid Expense Claims",
  "Historical Adjustment",
  "Rounding",
  "Tracking",
]);

/** Year-to-date balance of one chart row, from the demo journals (natural sign). */
export function demoYtd(code, name, type) {
  let total = 0;
  for (const j of journals)
    for (const [c, n, d, cr] of j.lines) if ((code && c === code) || (!code && !c && n === name)) total += d - cr;
  total = Math.round(total * 100) / 100;
  return CREDIT_NORMAL.has(type) ? -total || 0 : total;
}
