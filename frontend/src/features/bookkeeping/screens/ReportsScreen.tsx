/** Reporting (B9 C): the list of reports, or the one a menu item or the list opened. */

import { NotAdvice } from "../../papers/NotAdvice";
import type { ScreenProps } from "../navigation";
import { AccountTransactionsReport } from "./reports/AccountTransactionsReport";
import { AllReports } from "./reports/AllReports";
import { JournalReport } from "./reports/JournalReport";
import { reportOf, type ReportKey } from "./reports/reportList";
import type { DateRange } from "./reports/reportDates";
import { StatementReport } from "./reports/StatementReport";

export function ReportsScreen({ isApprover, focus, go }: ScreenProps) {
  const { key, ...opening } = reportOf(focus);
  if (!key) return <AllReports onOpen={(picked) => go("reports", picked)} />;
  return (
    <>
      <div>
        <button className="acctLink" onClick={() => go("reports")}>
          ‹ All reports
        </button>
      </div>
      <Report reportKey={key} opening={opening} isApprover={isApprover} go={go} />
      <NotAdvice />
    </>
  );
}

interface ReportProps extends Pick<ScreenProps, "isApprover" | "go"> {
  reportKey: ReportKey;
  opening: { accountId?: number; dates?: DateRange };
}

function Report({ reportKey, opening, isApprover, go }: ReportProps) {
  switch (reportKey) {
    case "account-transactions":
      return <AccountTransactionsReport {...opening} isApprover={isApprover} />;
    case "journal-report":
      return <JournalReport go={go} />;
    default:
      return <StatementReport reportKey={reportKey} isApprover={isApprover} />;
  }
}
