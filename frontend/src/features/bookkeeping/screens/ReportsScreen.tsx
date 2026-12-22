/** Reporting (B9 C): the list of reports, or the one a menu item or the list opened. */

import type { ScreenProps } from "../navigation";
import { AccountTransactionsReport } from "./reports/AccountTransactionsReport";
import { AllReports } from "./reports/AllReports";
import { JournalReport } from "./reports/JournalReport";
import { REPORTS, type ReportKey } from "./reports/reportList";
import { StatementReport } from "./reports/StatementReport";

export function ReportsScreen({ isApprover, focus, go }: ScreenProps) {
  const report = REPORTS.find((item) => item.key === focus);
  if (!report) return <AllReports onOpen={(key) => go("reports", key)} />;
  return (
    <>
      <div>
        <button className="acctLink" onClick={() => go("reports")}>
          ‹ All reports
        </button>
      </div>
      <Report reportKey={report.key} isApprover={isApprover} go={go} />
    </>
  );
}

function Report({ reportKey, isApprover, go }: { reportKey: ReportKey } & Pick<ScreenProps, "isApprover" | "go">) {
  switch (reportKey) {
    case "account-transactions":
      return <AccountTransactionsReport isApprover={isApprover} />;
    case "journal-report":
      return <JournalReport go={go} />;
    default:
      return <StatementReport reportKey={reportKey} isApprover={isApprover} />;
  }
}
