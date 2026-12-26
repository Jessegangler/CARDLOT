/**
 * Chart of accounts (B9 B), laid out like Xero's: the buttons across the top, a tab per account kind, tick boxes for
 * Delete, Archive and Change tax rate, search, and the YTD per account. Only the approver changes the chart.
 */

import { useState } from "react";
import { booksApi, type Account } from "../api";
import { money } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { refreshPaymentAccounts } from "../../settings/businessApi";
import { AccountFormModal, type AccountFormMode } from "./chart/AccountFormModal";
import { ChangeTaxRateModal, DeleteAccountsModal } from "./chart/BulkActionModals";
import { EmptyChartPanel, MissingAccountsWarning } from "./chart/ChartStartPanels";
import {
  CHART_TABS,
  DEFAULT_SORT,
  nextSort,
  tabCounts,
  visibleAccounts,
  type ChartTab,
  type Sort,
  type SortColumn,
} from "./chart/chartView";
import { ImportChartModal } from "./chart/ImportChartModal";
import { MatchAccountsModal } from "./chart/MatchAccountsModal";

type OpenDialog =
  AccountFormMode | { kind: "import" } | { kind: "match" } | { kind: "tax-rate" } | { kind: "delete" } | null;

const COLUMNS: { column: SortColumn; label: string; numeric?: boolean }[] = [
  { column: "code", label: "Code" },
  { column: "name", label: "Name" },
  { column: "xero_type", label: "Type" },
  { column: "tax_rate", label: "Tax Rate" },
  { column: "ytd_cents", label: "YTD", numeric: true },
];

export function ChartOfAccountsScreen({ isApprover }: ScreenProps) {
  const accounts = useLoad(() => booksApi.accounts());
  const options = useLoad(() => booksApi.accountOptions());
  const postingRuleCheck = useLoad(() => booksApi.postingRuleCheck());
  const [tab, setTab] = useState<ChartTab>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const action = useAction();

  const all = accounts.data ?? [];
  const rows = visibleAccounts(all, tab, search, sort);
  const counts = tabCounts(all);
  const selected = rows.filter((account) => selectedIds.has(account.id));

  function changeTab(next: ChartTab) {
    setTab(next);
    setSelectedIds(new Set());
  }

  function afterChange() {
    setDialog(null);
    setSelectedIds(new Set());
    accounts.reload();
    postingRuleCheck.reload();
    refreshPaymentAccounts();
  }

  function toggle(id: number) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const ids = selected.map((account) => account.id);
  const allTicked = rows.length > 0 && selected.length === rows.length;
  const chartIsEmpty = accounts.data !== null && all.length === 0;

  return (
    <>
      <div className="bkRow bkActionBar">
        {isApprover ? (
          <>
            <button className="btn" onClick={() => setDialog({ kind: "add" })}>
              + Add Account
            </button>
            <button className="btn" onClick={() => setDialog({ kind: "add-bank" })}>
              + Add Bank Account
            </button>
          </>
        ) : null}
        <button className="btn2" disabled={action.busy} onClick={() => action.run(booksApi.printChart)}>
          Print PDF
        </button>
        {isApprover ? (
          <button className="btn2" onClick={() => setDialog({ kind: "import" })}>
            Import
          </button>
        ) : null}
        {isApprover && !chartIsEmpty ? (
          <button className="btn2" onClick={() => setDialog({ kind: "match" })}>
            What goes where
          </button>
        ) : null}
        <button className="btn2" disabled={action.busy} onClick={() => action.run(booksApi.exportChart)}>
          Export
        </button>
      </div>
      <ErrorNote text={action.error} />
      {chartIsEmpty ? null : (
        <MissingAccountsWarning
          missing={postingRuleCheck.data?.missing ?? []}
          isApprover={isApprover}
          onMatch={() => setDialog({ kind: "match" })}
          onAdded={afterChange}
        />
      )}

      {chartIsEmpty ? (
        <Card title="Accounts" flow="B10 D">
          <EmptyChartPanel
            isApprover={isApprover}
            onImport={() => setDialog({ kind: "import" })}
            onAddAccount={() => setDialog({ kind: "add" })}
            onFilled={afterChange}
          />
        </Card>
      ) : (
        <Card title="Accounts" flow="B9 B">
          <div className="bkTabs" role="tablist">
            {CHART_TABS.map((item) => (
              <button
                key={item.tab}
                role="tab"
                aria-selected={item.tab === tab}
                className={item.tab === tab ? "acctTab acctTabOn" : "acctTab"}
                onClick={() => changeTab(item.tab)}
              >
                {item.label} <span className="bkMuted">({counts[item.tab] ?? 0})</span>
              </button>
            ))}
          </div>

          <div className="bkRow bkToolbar">
            {isApprover ? (
              <>
                <button className="btn2" disabled={!ids.length} onClick={() => setDialog({ kind: "delete" })}>
                  Delete
                </button>
                {tab === "archived" ? (
                  <button
                    className="btn2"
                    disabled={!ids.length || action.busy}
                    onClick={() => action.run(() => booksApi.restoreAccounts(ids), afterChange)}
                  >
                    Restore
                  </button>
                ) : (
                  <button
                    className="btn2"
                    disabled={!ids.length || action.busy}
                    onClick={() => action.run(() => booksApi.archiveAccounts(ids), afterChange)}
                  >
                    Archive
                  </button>
                )}
                <button className="btn2" disabled={!ids.length} onClick={() => setDialog({ kind: "tax-rate" })}>
                  Change Tax Rate
                </button>
                <span className="bkMuted">
                  {ids.length ? `${ids.length} selected` : "Tick accounts to change them"}
                </span>
              </>
            ) : null}
            <span style={{ flex: "1" }}></span>
            <input
              className="in bkSearch"
              type="search"
              placeholder="Search by code, name, type or description"
              aria-label="Search accounts"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <LoadState
            loading={accounts.loading}
            error={accounts.error}
            empty={rows.length === 0}
            emptyText="No accounts here."
          >
            <div className="wide-table">
              <table className="bkTable bkChart bkStack">
                <thead>
                  <tr>
                    {isApprover ? (
                      <th className="bkTick">
                        <label className="bkTickBox">
                          <input
                            type="checkbox"
                            aria-label="Tick every account shown"
                            checked={allTicked}
                            onChange={() => setSelectedIds(new Set(allTicked ? [] : rows.map((account) => account.id)))}
                          />
                        </label>
                      </th>
                    ) : null}
                    {COLUMNS.map((item) => (
                      <th
                        key={item.column}
                        className={item.numeric ? "num" : undefined}
                        aria-sort={ariaSort(sort, item.column)}
                      >
                        <button className="bkSortHead" onClick={() => setSort(nextSort(sort, item.column))}>
                          {item.label}
                          {sort.column === item.column ? (sort.ascending ? " ▲" : " ▼") : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((account) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      isApprover={isApprover}
                      ticked={selectedIds.has(account.id)}
                      onTick={() => toggle(account.id)}
                      onOpen={() => setDialog({ kind: "edit", account })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </LoadState>
        </Card>
      )}

      <ChartDialog
        dialog={dialog}
        accounts={all}
        selected={selected}
        taxRates={options.data?.tax_rates ?? []}
        accountTypes={options.data?.account_types ?? []}
        onClose={() => setDialog(null)}
        onDone={afterChange}
      />
    </>
  );
}

function AccountRow({
  account,
  isApprover,
  ticked,
  onTick,
  onOpen,
}: {
  account: Account;
  isApprover: boolean;
  ticked: boolean;
  onTick: () => void;
  onOpen: () => void;
}) {
  return (
    <tr className={ticked ? "bkRowTicked" : undefined}>
      {isApprover ? (
        <td className="bkTick">
          <label className="bkTickBox">
            <input type="checkbox" aria-label={`Tick ${account.name}`} checked={ticked} onChange={onTick} />
          </label>
        </td>
      ) : null}
      <td>{account.code}</td>
      <td className="bkStackName">
        {isApprover ? (
          <button className="acctLink bkAccountName" onClick={onOpen}>
            {account.name}
          </button>
        ) : (
          <span className="bkAccountName">{account.name}</span>
        )}
        {account.description ? <div className="bkMuted bkAccountDescription">{account.description}</div> : null}
      </td>
      <td>{account.xero_type}</td>
      <td>{account.tax_rate}</td>
      <td className="num" data-label="YTD">
        {money(account.ytd_cents)}
      </td>
    </tr>
  );
}

/** Whichever dialog is open: add or edit an account, import, change tax rate, or delete. */
function ChartDialog({
  dialog,
  accounts,
  selected,
  taxRates,
  accountTypes,
  onClose,
  onDone,
}: {
  dialog: OpenDialog;
  accounts: Account[];
  selected: Account[];
  taxRates: string[];
  accountTypes: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  if (dialog === null) return null;
  switch (dialog.kind) {
    case "import":
      return <ImportChartModal onClose={onClose} onImported={onDone} />;
    case "match":
      return <MatchAccountsModal accounts={accounts} onClose={onClose} onDone={onDone} />;
    case "tax-rate":
      return <ChangeTaxRateModal accounts={selected} taxRates={taxRates} onClose={onClose} onDone={onDone} />;
    case "delete":
      return <DeleteAccountsModal accounts={selected} onClose={onClose} onDone={onDone} />;
    default:
      return (
        <AccountFormModal
          mode={dialog}
          options={{ tax_rates: taxRates, account_types: accountTypes }}
          onClose={onClose}
          onSaved={onDone}
        />
      );
  }
}

function ariaSort(sort: Sort, column: SortColumn): "ascending" | "descending" | undefined {
  if (sort.column !== column) return undefined;
  return sort.ascending ? "ascending" : "descending";
}
