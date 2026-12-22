/** The reports on Reporting › All reports. */

import type { StatementKey } from "../../api";
import type { Focus } from "../../navigation";
import type { DateRange } from "./reportDates";

export type ReportKey = StatementKey | "account-transactions" | "journal-report";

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
  {
    key: "account-transactions",
    label: "Account Transactions",
    group: "For the accountant",
    answers: "Everything booked to an account, with a running balance and where the money went.",
  },
  {
    key: "journal-report",
    label: "Journal Report",
    group: "For the accountant",
    answers: "Every entry with its debits and credits, cost of goods sold included, and who posted it.",
  },
];

/** The screen's focus (navigation.ts) that opens Account Transactions on one account and its dates. */
export function transactionsFocus(accountId: number, dates: DateRange): string {
  return ["account-transactions", accountId, dates.from, dates.to].join("_");
}

/** What a focus opens: a report, and for Account Transactions perhaps an account with its dates. */
export function reportOf(focus: Focus | undefined): { key?: ReportKey; accountId?: number; dates?: DateRange } {
  const [key, accountId, from, to] = String(focus ?? "").split("_");
  const report = REPORTS.find((item) => item.key === key);
  if (!report) return {};
  return to ? { key: report.key, accountId: Number(accountId), dates: { from, to } } : { key: report.key };
}
