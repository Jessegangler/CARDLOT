import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { stopSupport, untilWhen, useSupport } from "./supportApi";
import "./support.css";

/** On every page, for everyone, while support may look inside. */
export function SupportBanner() {
  const support = useSupport();
  const stop = useAction();
  if (!support?.until) return null;
  const until = untilWhen(support.until);
  if (support.is_support) {
    return (
      <div className="supportBanner" role="note">
        You are looking along as CARDLOT support until {until}. You can&apos;t change anything.
      </div>
    );
  }
  return (
    <div className="supportBanner" role="note">
      CARDLOT support can look at this business until {until}. They can&apos;t change anything.
      {can("account") ? (
        <button className="btn2" disabled={stop.busy} onClick={() => stop.run(stopSupport)}>
          Stop now
        </button>
      ) : null}
      {stop.error ? <span role="alert">{stop.error}</span> : null}
    </div>
  );
}
