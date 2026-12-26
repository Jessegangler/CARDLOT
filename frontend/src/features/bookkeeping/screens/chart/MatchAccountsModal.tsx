/**
 * Which account each thing is booked to (#432). A chart from another program has codes and names of its own: here a
 * person says which account is meant, or has a new one made. Nothing changes until Save.
 */

import { useState } from "react";
import { booksApi, type Account, type AccountUse } from "../../api";
import { accountLabel } from "../../format";
import { ErrorNote, LoadState, Modal } from "../../ui";
import { useAction, useLoad } from "../../useLoad";

/** An account id, or null for a new one. */
type Pick = number | null;

export function MatchAccountsModal({
  accounts,
  onClose,
  onDone,
}: {
  accounts: Account[];
  onClose: () => void;
  onDone: () => void;
}) {
  const uses = useLoad(() => booksApi.accountUses());
  const [picked, setPicked] = useState<Record<string, Pick>>({});
  const save = useAction();

  const rows = uses.data ?? [];
  const pickOf = (use: AccountUse): Pick =>
    use.code in picked ? picked[use.code] : (use.account_id ?? use.suggested_account_id);
  const picks = rows.map(pickOf);
  const changes = rows.filter((use) => use.account_id === null || pickOf(use) !== use.account_id);
  const twice = accounts.filter((account) => picks.filter((id) => id === account.id).length > 1);

  return (
    <Modal
      title="What goes where"
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={save.busy || !changes.length || twice.length > 0}
            onClick={() =>
              save.run(
                () => booksApi.matchAccounts(Object.fromEntries(changes.map((use) => [use.code, pickOf(use)]))),
                onDone,
              )
            }
          >
            Save
          </button>
        </>
      }
    >
      <p>Pick the account of your chart for each thing CARDLOT books. Each needs an account of its own.</p>
      <LoadState loading={uses.loading} error={uses.error}>
        <table className="bkTable">
          <tbody>
            {rows.map((use) => (
              <tr key={use.code}>
                <td>{use.name}</td>
                <td>
                  <select
                    className="in"
                    aria-label={`Account for ${use.name}`}
                    disabled={use.is_fixed}
                    title={use.is_fixed ? "CARDLOT has booked there already, so it stays." : undefined}
                    value={pickOf(use) ?? ""}
                    onChange={(e) =>
                      setPicked({ ...picked, [use.code]: e.target.value === "" ? null : Number(e.target.value) })
                    }
                  >
                    <option value="">Make a new account</option>
                    {accounts
                      .filter((account) => account.id === pickOf(use) || (account.active && account.kind === use.kind))
                      .map((account) => (
                        <option key={account.id} value={account.id}>
                          {accountLabel(account)}
                        </option>
                      ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </LoadState>
      {twice.length ? <ErrorNote text={`Picked more than once: ${twice.map(accountLabel).join(", ")}.`} /> : null}
      <ErrorNote text={save.error} />
    </Modal>
  );
}
