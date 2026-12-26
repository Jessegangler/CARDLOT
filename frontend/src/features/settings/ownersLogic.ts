// The form that says who owns the business from a day on, with percentages that add up to exactly 100 (#429).

import type { NewShare, OwnerChange } from "./ownersApi";

const HUNDREDTHS = 10_000; // of a percent, in the whole

export interface ShareRow {
  /** Null for somebody new. */
  owner_id: number | null;
  name: string;
  /** As typed: "40" or "33.33". */
  percent: string;
  /** An equal share, kept exactly: a third is no percentage with two decimals. Typing takes it off. */
  exact: number | null;
}

export const emptyRow = (): ShareRow => ({ owner_id: null, name: "", percent: "", exact: null });

const percentOf = (share: number, whole: number): string => String(Math.round((share / whole) * HUNDREDTHS) / 100);

/** The form starts with the owners and shares there are now. */
export function rowsFrom(change: OwnerChange | undefined, whole: number, nameOf: (id: number) => string): ShareRow[] {
  if (!change) return [emptyRow()];
  return change.shares.map(({ owner_id, share }) => ({
    owner_id,
    name: nameOf(owner_id),
    percent: percentOf(share, whole),
    exact: share,
  }));
}

export function equalShares(rows: ShareRow[], whole: number): ShareRow[] {
  const exact = whole / rows.length;
  return rows.map((row) => ({ ...row, percent: percentOf(exact, whole), exact }));
}

/** Null when what was typed is no percentage with at most two decimals. */
function shareOf(row: ShareRow, whole: number): number | null {
  if (row.exact !== null) return row.exact;
  const typed = /^(\d{1,3})(?:\.(\d{1,2}))?%?$/.exec(row.percent.trim());
  if (!typed) return null;
  return (Number(typed[1]) * 100 + Number((typed[2] ?? "").padEnd(2, "0"))) * (whole / HUNDREDTHS);
}

/** What goes to the server, or what is still wrong. One owner has everything, so nobody types 100. */
export function readRows(rows: ShareRow[], whole: number): { shares: NewShare[]; problem: string } {
  const shares = rows.map((row) => ({
    owner_id: row.owner_id,
    name: row.name.trim(),
    share: rows.length === 1 ? whole : (shareOf(row, whole) ?? 0),
  }));
  if (shares.some((each) => !each.name)) return { shares, problem: "Every owner needs a name." };
  if (shares.some((each) => each.share <= 0))
    return { shares, problem: "Give every owner a percentage, like 40 or 33.33." };
  const total = shares.reduce((sum, each) => sum + each.share, 0);
  if (total !== whole)
    return { shares, problem: `The percentages have to add up to exactly 100. Now: ${percentOf(total, whole)}.` };
  return { shares, problem: "" };
}
