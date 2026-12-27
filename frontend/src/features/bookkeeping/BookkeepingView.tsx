// Bookkeeping hub (flowchart pages B0 to B11), on the real API.
// The top menu (TopMenu.tsx) follows Xero's. Each screen loads its own data from /api/bookkeeping (see api.ts);
// the app shell only passes who is signed in and which screen to open (other areas can open a screen, e.g. Sabo
// opens Payouts).

import { OwnerWord } from "../../lib/owners";
import { BookWords } from "../help/BookWords";
import { loadBusiness, NO_NAME } from "../settings/businessApi";
import "./bookkeeping.css";
import type { ViewProps } from "../../app/types";
import { menuOf, SCREEN_TITLES, type BooksTab, type Focus, type GoTo, type ScreenProps } from "./navigation";
import { BankAccountsScreen } from "./screens/BankAccountsScreen";
import { BankRulesScreen } from "./screens/BankRulesScreen";
import { ChartOfAccountsScreen } from "./screens/ChartOfAccountsScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { JournalsScreen } from "./screens/JournalsScreen";
import { MonthEndScreen } from "./screens/MonthEndScreen";
import { PayoutsScreen } from "./screens/PayoutsScreen";
import { ReconcileScreen } from "./screens/ReconcileScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { SalesScreen } from "./screens/SalesScreen";
import { SalesTaxScreen } from "./screens/SalesTaxScreen";
import { ImportsExportsScreen } from "./screens/ImportsExportsScreen";
import { YearEndScreen } from "./screens/YearEndScreen";
import { TopMenu } from "./TopMenu";
import { useLoad } from "./useLoad";

const SCREENS: Record<BooksTab, (props: ScreenProps) => React.JSX.Element> = {
  home: DashboardScreen,
  sales: SalesScreen,
  payouts: PayoutsScreen,
  reports: ReportsScreen,
  "bank-accounts": BankAccountsScreen,
  reconcile: ReconcileScreen,
  "bank-rules": BankRulesScreen,
  coa: ChartOfAccountsScreen,
  journals: JournalsScreen,
  month: MonthEndScreen,
  year: YearEndScreen,
  "sales-tax": SalesTaxScreen,
  imports: ImportsExportsScreen,
};

export function BookkeepingView({ v }: ViewProps) {
  const tab: BooksTab = v.bkTab in SCREENS ? v.bkTab : "home";
  const focus: Focus | undefined = v.bkFocus;
  const go: GoTo = v.bkGo;
  const isApprover = v.canPost;
  const heading = SCREEN_TITLES[tab];
  const Screen = SCREENS[tab];
  // At the left of the top bar, as Xero shows the organisation.
  const organisation = useLoad(loadBusiness).data?.legal_name || NO_NAME;

  return (
    <div className="acct" style={{ flex: "1", display: "flex", flexDirection: "column", minWidth: "0" }}>
      <nav className="xNav">
        <button className="xBack" onClick={v.goHome}>
          ‹ CARDLOT
        </button>
        <TopMenu organisation={organisation} current={tab} go={go} onSignOut={v.signInOn ? v.goLogin : undefined} />
        <span className="xGap"></span>
        <button className="xBack xPartner" onClick={v.openPartnerMoney}>
          {OwnerWord()} money
        </button>
        <span className="xWho">
          {v.meName}
          {isApprover ? " · you approve and lock" : " · you can look, upload and start drafts. The approver approves."}
        </span>
      </nav>
      <main className="bkMain">
        <div>
          <div className="acctCrumb">
            {menuOf(tab)?.label ?? organisation} › {heading.title}
          </div>
          <h1 className="acctH1">{heading.title}</h1>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>{heading.subtitle}</div>
          {heading.words ? <BookWords words={heading.words} /> : null}
        </div>
        <Screen key={`${tab}:${focus ?? ""}`} isApprover={isApprover} go={go} focus={focus} />
      </main>
    </div>
  );
}
