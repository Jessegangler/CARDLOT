// What a search result opens over any page: the card window for a card or sale, and the entry for an entry or
// receipt. Payouts and pages go to their own screens instead.

import { Overlay } from "../../lib/Overlay";
import { useEscape } from "../../lib/useEscape";
import { CardDetails } from "../inventory/cards/CardDetails";
import { EntryCard } from "../bookkeeping/screens/EntryCard";

interface FoundWindowsProps {
  cardId: number | null;
  entryId: number | null;
  isApprover: boolean;
  close: () => void;
}

export function FoundWindows({ cardId, entryId, isApprover, close }: FoundWindowsProps) {
  useEscape(cardId === null && entryId !== null, close);
  if (cardId !== null) {
    return <CardDetails cardId={cardId} onClose={close} onSaved={() => undefined} spotOf={() => null} />;
  }
  if (entryId === null) return null;
  return (
    <Overlay label="Bookkeeping entry" onClickBeside={close}>
      <div className="card purchase-card">
        <div className="purchase-head">
          <b>Bookkeeping entry</b>
          <button className="btn2" onClick={close}>
            Close
          </button>
        </div>
        <EntryCard entryId={entryId} isApprover={isApprover} onChanged={() => undefined} />
      </div>
    </Overlay>
  );
}
