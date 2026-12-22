/**
 * Dashboard (B11), laid out like Xero's business overview in three columns: net profit or loss and the bank
 * accounts; the watchlist and sales by channel; then Tasks (what is waiting on Jesse) above cash in and out.
 * "Import legacy files" at the bottom opens Imports and exports; payout files go in Reconcile. Xero's invoice and bill cards are left out: CARDLOT does not send invoices or pay bills here.
 */

import { booksApi } from "../api";
import { todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, LoadState } from "../ui";
import { useLoad } from "../useLoad";
import { MoneyAccountsTable } from "./dashboard/MoneyAccountsTable";
import { AccountWatchlist, CashInOutChart, NetProfitYearToDate, SalesByChannel } from "./dashboard/DashboardWidgets";
import { TasksCard } from "./dashboard/TasksCard";
import { useMoneyAccounts } from "./moneyAccounts";

export function DashboardScreen({ go }: ScreenProps) {
  const summary = useLoad(() => booksApi.summary());
  const drafts = useLoad(() => booksApi.entries("draft"));
  const banks = useMoneyAccounts();
  const figures = useLoad(() => booksApi.dashboard());
  const f = figures.data;
  const figuresState = { loading: figures.loading, error: figures.error, empty: !f };

  return (
    <div className="bkDashGrid">
      <div className="bkDashColumn">
        <Card title="Net profit or loss · Year to date" flow="B9 C">
          <LoadState {...figuresState}>
            {f ? (
              <NetProfitYearToDate
                yearToDate={f.profit_year_to_date}
                month={f.profit_this_month}
                today={todayIso()}
                go={go}
              />
            ) : null}
          </LoadState>
        </Card>
        <Card title="Bank accounts" flow="B7">
          <MoneyAccountsTable banks={banks} go={go} />
        </Card>
      </div>
      <div className="bkDashColumn">
        <Card title="Account watchlist" flow="B9 B">
          <LoadState {...figuresState}>{f ? <AccountWatchlist accounts={f.watchlist} /> : null}</LoadState>
        </Card>
        <Card title="Sales by channel, this year" flow="B9 C">
          <LoadState {...figuresState}>{f ? <SalesByChannel sales={f.sales_by_channel} /> : null}</LoadState>
        </Card>
      </div>
      <div className="bkDashColumn">
        <LoadState
          loading={figures.loading || summary.loading}
          error={figures.error || summary.error}
          empty={!f || !summary.data}
        >
          <TasksCard
            reconcileTasks={f?.reconcile_tasks ?? []}
            payoutsWaiting={summary.data?.payouts_waiting ?? 0}
            draftsToPost={drafts.data?.length ?? 0}
            go={go}
          />
        </LoadState>
        <Card title="Cash in and out · Last 6 months" flow="B7">
          <LoadState {...figuresState}>
            {f ? (
              <>
                <CashInOutChart months={f.cash_flow} />
                <button className="btn bkCardLink" onClick={() => go("bank-accounts")}>
                  Go to Bank accounts
                </button>
              </>
            ) : null}
          </LoadState>
        </Card>
      </div>
      <div className="bkDashFooter">
        <button className="bkSmallButton" onClick={() => go("imports")}>
          Import legacy files
        </button>
      </div>
    </div>
  );
}
