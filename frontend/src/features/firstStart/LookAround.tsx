import { postJson } from "../../lib/apiClient";
import { startLookingAround } from "../../lib/lookingAround";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction } from "../bookkeeping/useLoad";

/** Opens a made-up business to click around in, before or after they set up their own (#441). */
export function LookAround() {
  const making = useAction();
  const open = () =>
    void making.run(async () => {
      await postJson("/api/first-start/look-around", {});
      startLookingAround();
    });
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
