// Shown instead of the New Purchase form when an earlier one was interrupted (#518): go on with it or discard it, or, when
// the purchase itself was saved, send the receipt that may be missing.

import { useState } from "react";
import { attachReceipt, listReceipts } from "../../../lib/receiptsApi";
import { serverTime } from "../../../lib/serverTime";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { dropDraft, type FoundDraft } from "./purchaseDraft";

interface Props {
  draft: FoundDraft;
  resume: () => void;
  /** The draft is gone, so a new form can start. */
  gone: () => void;
}

export function PurchaseDraftOffer({ draft, resume, gone }: Props) {
  const action = useAction();
  const [isSure, setSure] = useState(false);
  const { vendor, cards } = draft.content;
  const what = `${cards.length} ${cards.length === 1 ? "card" : "cards"}${vendor ? ` from ${vendor}` : ""}`;
  const drop = () => void action.run(() => dropDraft(draft.client_id), gone);
  return (
    <div>
      {draft.entry_id !== null ? (
        <SavedAlready draft={draft} entryId={draft.entry_id} what={what} busy={action.busy} done={drop} />
      ) : (
        <>
          {draft.was_saved ? (
            <p>
              <b>This purchase was saved, and then its entry was deleted in the books: {what}.</b> Check that nobody has
              entered it again. If they have, discard this one, or it is in the books twice.
            </p>
          ) : (
            <p>
              <b>You have an unfinished purchase: {what}.</b> Last kept {serverTime(draft.saved_at).toLocaleString()} on
              the CARDLOT server, under your sign-in. It is not in the inventory or the books.
            </p>
          )}
          <div className="purchase-actions">
            <button className="btn2" disabled={action.busy} onClick={() => (isSure ? drop() : setSure(true))}>
              {isSure ? "Yes, discard it for good" : "Discard"}
            </button>
            <button className="btn" disabled={action.busy} onClick={resume}>
              {draft.was_saved ? "Enter it again" : "Resume"}
            </button>
          </div>
        </>
      )}
      {action.error ? (
        <div role="alert" className="purchase-error">
          {action.error}
        </div>
      ) : null}
    </div>
  );
}

function SavedAlready(props: { draft: FoundDraft; entryId: number; what: string; busy: boolean; done: () => void }) {
  const receipts = useLoad(() => listReceipts(props.entryId), String(props.entryId));
  const sending = useAction();
  const [receipt, setReceipt] = useState<File | null>(null);
  const count = receipts.data?.length ?? 0;
  const send = (file: File) =>
    void sending.run(async () => {
      await attachReceipt(props.entryId, file);
      await dropDraft(props.draft.client_id); // Nothing is missing any more, also when this is closed without Done.
    }, receipts.reload);
  return (
    <>
      <p>
        <b>Your last purchase was saved: {props.what}.</b> Don&apos;t enter it again. Its receipt or card pictures may
        not have been saved. A picture can be added on the card in the inventory.
      </p>
      <p>
        {receipts.data
          ? count
            ? "The receipt is saved."
            : "No receipt is saved with it."
          : "Looking for its receipt…"}
      </p>
      <input
        className="in"
        type="file"
        aria-label="Receipt photo"
        accept="image/*,application/pdf"
        onChange={(e) => setReceipt(e.target.files?.[0] ?? null)}
      />
      {sending.error || receipts.error ? (
        <div role="alert" className="purchase-error">
          {sending.error || receipts.error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button className="btn2" disabled={!receipt || sending.busy} onClick={() => receipt && send(receipt)}>
          Send the receipt
        </button>
        <button className="btn" disabled={props.busy || sending.busy} onClick={props.done}>
          Done
        </button>
      </div>
    </>
  );
}
