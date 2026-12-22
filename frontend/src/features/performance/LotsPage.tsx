// Performance › Lots and collections: which lots paid off, and what was spent on cards.

import { useLoad } from "../bookkeeping/useLoad";
import { LotTable } from "./LotTable";
import { MissingNote } from "./MissingNote";
import { NO_PURCHASES } from "./missingData";
import type { PageProps } from "./page";
import { loadLots } from "./performanceApi";
import { PurchasesSummary } from "./purchases/PurchasesSummary";

export function LotsPage({ check, openBooks }: PageProps) {
  const lots = useLoad(loadLots);
  return (
    <>
      <LotTable loaded={lots} openBooks={openBooks} />
      <PurchasesSummary
        emptyNote={check.booked_purchases === 0 ? <MissingNote missing={NO_PURCHASES} openBooks={openBooks} /> : null}
      />
    </>
  );
}
