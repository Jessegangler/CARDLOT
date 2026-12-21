// Bookkeeping hub (flowchart pages B0 to B11), on the real API.
// Each screen loads its own data from /api/bookkeeping (see api.ts); the app shell only passes who is signed in
// and which screen to open (other areas can open a screen, e.g. Sabo opens Payouts).

import "./bookkeeping.css";
import type { ViewProps } from "../../app/types";
import { BOOKS_TABS, type BooksTab, type GoTo, type ScreenProps } from "./navigation";
import { ChartOfAccountsScreen } from "./screens/ChartOfAccountsScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { JournalsScreen } from "./screens/JournalsScreen";
import { MonthEndScreen } from "./screens/MonthEndScreen";
import { PayoutsScreen } from "./screens/PayoutsScreen";
import { ReconcileScreen } from "./screens/ReconcileScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { YearEndScreen } from "./screens/YearEndScreen";

const SCREENS: Record<BooksTab, (props: ScreenProps) => React.JSX.Element> = {
  home: DashboardScreen,
  payouts: PayoutsScreen,
  reconcile: ReconcileScreen,
  journals: JournalsScreen,
  month: MonthEndScreen,
  reports: ReportsScreen,
  year: YearEndScreen,
  coa: ChartOfAccountsScreen,
};

export function BookkeepingView({ v }: ViewProps) {
  const tab: BooksTab = v.bkTab;
  const focus: number | undefined = v.bkFocus;
  const go: GoTo = v.bkGo;
  const isApprover = v.role === "approver";
  const current = BOOKS_TABS.find((item) => item.tab === tab) ?? BOOKS_TABS[0];
  const Screen = SCREENS[current.tab];

  return (
    <div className="acct" style={{ flex: "1", display: "flex", flexDirection: "column", minWidth: "0" }}>
      <nav className="xNav">
        <button className="xBack" onClick={v.goHome}>
          ‹ CARDLOT
        </button>
        <span className="xOrg">JLJCARDLOT LLC</span>
        {BOOKS_TABS.map((item) => (
          <button
            key={item.tab}
            className={item.tab === current.tab ? "xMenu xMenuOn" : "xMenu"}
            onClick={() => go(item.tab)}
          >
            {item.label}
          </button>
        ))}
        <span style={{ flex: "1" }}></span>
        <span style={{ fontSize: "12px", color: "#c9d4e2" }}>
          {v.me}
          {isApprover ? " · you approve and lock" : " · you can look, upload and start drafts. Jesse approves."}
        </span>
      </nav>
      <main
        style={{
          flex: "1",
          minWidth: "0",
          padding: "18px 24px 30px",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          maxWidth: "1240px",
          width: "100%",
          margin: "0 auto",
        }}
      >
        <div>
          <div className="acctCrumb">
            {"Accounting › "}
            {current.title} <span className="fc">{current.flow}</span>
          </div>
          <h1 className="acctH1">{current.title}</h1>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>{current.subtitle}</div>
        </div>
        <Screen key={`${current.tab}:${focus ?? ""}`} isApprover={isApprover} go={go} focus={focus} />
      </main>
    </div>
  );
}
