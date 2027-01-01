import { postJson } from "../../lib/apiClient";
import { startLookingAround } from "../../lib/lookingAround";
import { usePracticeCopy } from "../../lib/usePracticeCopy";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction } from "../bookkeeping/useLoad";

/** Opens a made-up business to click around in, before or after they set up their own (#441). */
export function LookAround() {
  const making = useAction();
  // The practice copy is itself a place to try things, and the server has no second one to offer there.
  const practiceCopy = usePracticeCopy();
  const open = () =>
    void making.run(async () => {
      await postJson("/api/first-start/look-around", {});
      startLookingAround();
    });
  if (practiceCopy) return null;
  return (
    <div className="look-around">
      <span>
        <b>Want to see it first?</b> Look around in a made-up business, full of cards and sales.
      </span>
      <button type="button" className="btn2" disabled={making.busy} onClick={open}>
        {making.busy ? "Getting it ready…" : "Look around first"}
      </button>
      <ErrorNote text={making.error} />
    </div>
  );
}
