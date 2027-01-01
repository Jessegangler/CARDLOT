/**
 * Jesse's switch "End a listing by itself when its card is sold somewhere else" (#231, step 2). Off until he turns it
 * on; only he can change it, and each change shows in History.
 */

import { useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { serverTime } from "../../lib/serverTime";
import { useLoad } from "../bookkeeping/useLoad";
import { loadAutoEnd, saveAutoEnd } from "./stillLiveApi";

const SWITCH_WORDS = "End a listing by itself when its card is sold somewhere else";

const whenChanged = (iso: string) =>
  serverTime(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

export function EbayAutoEndSwitch() {
  const setting = useLoad(loadAutoEnd);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = async (on: boolean) => {
    setBusy(true);
    setError("");
    try {
      await saveAutoEnd(on);
      setting.reload();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  if (setting.error) return <div className="sbWhat">{setting.error}</div>;
  if (!setting.data) return null;
  const { on, changed_at, changed_by, can_change } = setting.data;
  return (
    <div style={{ marginBottom: "8px" }}>
      <label>
        <input type="checkbox" checked={on} disabled={busy || !can_change} onChange={() => change(!on)} />{" "}
        {SWITCH_WORDS}
      </label>
      <div className="sbWhat">
        {on
          ? "On: when a card CARDLOT listed is sold, traded or taken off, CARDLOT ends its eBay listing at once, and keeps trying if that fails. With more of the same card left, it only lowers the number on eBay, and it takes one card out of a listing where buyers pick a card."
          : 'Off: nothing ends on eBay without a click on "End the listing".'}
        {changed_at && changed_by ? ` Changed by ${changed_by}, ${whenChanged(changed_at)}.` : ""}
        {can_change ? "" : " Only the approver can change it."}
      </div>
      {error ? <div role="alert">{error}</div> : null}
    </div>
  );
}
