// The names and percentages of the owners, for Settings › My business (#429) and the first start (#441).

import { emptyRow, equalShares, type ShareRow } from "./ownersLogic";

interface Props {
  rows: ShareRow[];
  whole: number;
  change: (rows: ShareRow[]) => void;
}

export function OwnerRows({ rows, change }: Omit<Props, "whole">) {
  const edit = (at: number, changed: Partial<ShareRow>) =>
    change(rows.map((row, index) => (index === at ? { ...row, ...changed } : row)));
  return rows.map((row, at) => (
    <p key={at} className="owner-row">
      <input
        className="in set-select"
        aria-label={`Owner ${at + 1}`}
        placeholder="Name"
        value={row.name}
        maxLength={60}
        disabled={row.owner_id !== null}
        onChange={(event) => edit(at, { name: event.target.value })}
      />{" "}
      {rows.length > 1 ? (
        <>
          <input
            className="in set-select"
            aria-label={`Percentage of owner ${at + 1}`}
            placeholder="%"
            inputMode="decimal"
            value={row.percent}
            onChange={(event) => edit(at, { percent: event.target.value, exact: null })}
          />{" "}
          <button type="button" className="btn2" onClick={() => change(rows.filter((_, index) => index !== at))}>
            Leave out
          </button>
        </>
      ) : (
        "owns 100%"
      )}
    </p>
  ));
}

export function MoreOwners({ rows, whole, change }: Props) {
  return (
    <>
      <button type="button" className="btn2" onClick={() => change([...rows, emptyRow()])}>
        Add an owner
      </button>
      {rows.length > 1 && whole % rows.length === 0 ? (
        <button type="button" className="btn2" onClick={() => change(equalShares(rows, whole))}>
          Equal shares
        </button>
      ) : null}
    </>
  );
}
