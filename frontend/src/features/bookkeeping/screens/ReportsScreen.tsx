/** Reporting (B9 C): the list of reports, or the one a menu item or the list opened. */

import type { ScreenProps } from "../navigation";
import { AllReports } from "./reports/AllReports";
import { REPORTS } from "./reports/reportList";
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
      <StatementReport reportKey={report.key} isApprover={isApprover} />
    </>
  );
}
