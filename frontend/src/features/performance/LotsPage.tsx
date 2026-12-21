// Performance › Lots and collections: which lots paid off, and what was spent on cards.

import { LotTable } from "./LotTable";
import { MissingNote } from "./MissingNote";
import { NO_PURCHASES } from "./missingData";
import type { PageProps } from "./page";
import { PurchasesSummary } from "./purchases/PurchasesSummary";

export function LotsPage({ check, openBooks }: PageProps) {
  return (
    <>
      <LotTable openBooks={openBooks} />
      <PurchasesSummary
        emptyNote={check.booked_purchases === 0 ? <MissingNote missing={NO_PURCHASES} openBooks={openBooks} /> : null}
      />
    </>
  );
}
