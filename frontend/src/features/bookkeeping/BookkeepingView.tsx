// Bookkeeping hub (flowchart pages B0 to B11), on the real API.
// The top menu (TopMenu.tsx) follows Xero's. Each screen loads its own data from /api/bookkeeping (see api.ts);
// the app shell only passes who is signed in and which screen to open (other areas can open a screen, e.g. Sabo
// opens Payouts).

import "./bookkeeping.css";
import type { ViewProps } from "../../app/types";
import { menuOf, SCREEN_TITLES, type BooksTab, type Focus, type GoTo, type ScreenProps } from "./navigation";
import { BankAccountsScreen } from "./screens/BankAccountsScreen";
import { ChartOfAccountsScreen } from "./screens/ChartOfAccountsScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { JournalsScreen } from "./screens/JournalsScreen";
import { MonthEndScreen } from "./screens/MonthEndScreen";
import { PayoutsScreen } from "./screens/PayoutsScreen";
import { ReconcileScreen } from "./screens/ReconcileScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { SalesTaxScreen } from "./screens/SalesTaxScreen";
import { YearEndScreen } from "./screens/YearEndScreen";
import { TopMenu } from "./TopMenu";

const SCREENS: Record<BooksTab, (props: ScreenProps) => React.JSX.Element> = {
  home: DashboardScreen,
  payouts: PayoutsScreen,
  reports: ReportsScreen,
  "bank-accounts": BankAccountsScreen,
  reconcile: ReconcileScreen,
  coa: ChartOfAccountsScreen,
  journals: JournalsScreen,
  month: MonthEndScreen,
  year: YearEndScreen,
  "sales-tax": SalesTaxScreen,
};

export function BookkeepingView({ v }: ViewProps) {
  const tab: BooksTab = v.bkTab in SCREENS ? v.bkTab : "home";
  const focus: Focus | undefined = v.bkFocus;
  const go: GoTo = v.bkGo;
  const isApprover = v.role === "approver";
  const heading = SCREEN_TITLES[tab];
  const Screen = SCREENS[tab];

  return (
    <div className="acct" style={{ flex: "1", display: "flex", flexDirection: "column", minWidth: "0" }}>
      <nav className="xNav">
        <button className="xBack" onClick={v.goHome}>
          ‹ CARDLOT
        </button>
        <span className="xOrg">JLJCARDLOT LLC</span>
        <TopMenu current={tab} go={go} />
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
            {menuOf(tab)?.label ?? "Home"} › {heading.title} <span className="fc">{heading.flow}</span>
          </div>
          <h1 className="acctH1">{heading.title}</h1>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>{heading.subtitle}</div>
        </div>
        <Screen key={`${tab}:${focus ?? ""}`} isApprover={isApprover} go={go} focus={focus} />
      </main>
    </div>
  );
}
