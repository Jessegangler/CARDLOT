/** Chart of accounts (B9 B): the Xero chart as seeded and imported. Read-only here. */

import { useState } from "react";
import { booksApi } from "../api";
import type { ScreenProps } from "../navigation";
import { Card, LoadState } from "../ui";
import { useLoad } from "../useLoad";

export function ChartOfAccountsScreen(_props: ScreenProps) {
  const accounts = useLoad(() => booksApi.accounts());
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const needle = search.trim().toLowerCase();
  const rows = (accounts.data ?? []).filter(
    (account) =>
      (showInactive || account.active) &&
      (!needle || `${account.code ?? ""} ${account.name} ${account.xero_type}`.toLowerCase().includes(needle)),
  );

  return (
    <Card title="Accounts" flow="B9 B">
      <div className="bkRow" style={{ margin: "8px 0" }}>
        <input
          className="in"
          placeholder="Search code, name or type"
          aria-label="Search accounts"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: "320px" }}
        />
        <label className="bkRow">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
      </div>
      <LoadState loading={accounts.loading} error={accounts.error} empty={rows.length === 0} emptyText="No accounts.">
        <table className="bkTable">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Type</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((account) => (
              <tr key={account.id}>
                <td>{account.code}</td>
                <td>{account.name}</td>
                <td>{account.xero_type}</td>
                <td className="bkMuted">{account.active ? (account.is_bank ? "Bank" : "") : "Inactive"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </LoadState>
    </Card>
  );
}
