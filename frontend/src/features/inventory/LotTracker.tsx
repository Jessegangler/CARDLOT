// Lot tracker: each lot's money back against its cost (7e). The table is shared with Performance.

import type { ViewProps } from "../../app/types";
import { LotTable } from "../performance/LotTable";

export function LotTracker({ v }: ViewProps) {
  return (
    <>
      <h1 className="h2">Lot tracker</h1>
      <LotTable openBooks={v.openBooks} />
    </>
  );
}
