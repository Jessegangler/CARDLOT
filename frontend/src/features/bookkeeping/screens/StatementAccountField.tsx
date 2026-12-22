/** "Which account is this for?" for a statement file, so the server can refuse one that belongs to another account. */

import type { Account } from "../api";

interface Props {
  accounts: Account[];
  value: string;
  onChange: (accountName: string) => void;
}

export function StatementAccountField({ accounts, value, onChange }: Props) {
  return (
    <label className="recField recFieldWide">
      <span>Which account is this for?</span>
      <select className="in" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose an account</option>
        {accounts.map((account) => (
          <option key={account.id} value={account.name}>
            {account.name}
          </option>
        ))}
      </select>
    </label>
  );
}
