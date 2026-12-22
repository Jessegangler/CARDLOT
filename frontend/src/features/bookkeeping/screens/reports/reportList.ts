/** The reports on Reporting › All reports. */

import type { StatementKey } from "../../api";

export type ReportKey = StatementKey;

export const REPORT_GROUPS = ["Financial statements", "For the accountant"] as const;

export const REPORTS: { key: ReportKey; label: string; group: (typeof REPORT_GROUPS)[number]; answers: string }[] = [
  {
    key: "profit-and-loss",
    label: "Profit and Loss",
    group: "Financial statements",
    answers: "What came in, what the cards cost, what was spent, and what is left.",
  },
  {
    key: "balance-sheet",
    label: "Balance Sheet",
    group: "Financial statements",
    answers: "What the business owns, what it owes, and each partner's share, on one day.",
  },
  {
    key: "trial-balance",
    label: "Trial Balance",
    group: "For the accountant",
    answers: "Every account's balance as a debit or a credit. Both sides come to the same total.",
  },
];
