// Connecting eBay, once: sign in on eBay's page, paste the address it ends on, then pick the policies to list with.

import { useEffect, useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { onConnected } from "../../sabo/ebayReturn";
import {
  finishEbaySignIn,
  loadListingChoices,
  saveListingSettings,
  startEbaySignIn,
  type EbayStatus,
  type ListingSettings,
  type PolicyChoice,
  type SignInFallback,
} from "./saboSellerApi";

interface EbaySetupProps {
  status: EbayStatus;
  onChanged: () => void;
}

export function EbaySetup({ status, onChanged }: EbaySetupProps) {
  if (status.environment === "") {
    return (
      <div className="saboSeller-setup">
        I can't list on eBay yet: its keys aren't on the server. The price check works without them, from our own sales.
      </div>
    );
  }
  if (status.ready_to_list) {
    return status.environment === "sandbox" ? (
      <div className="saboSeller-setup">Test mode: listings go to eBay's pretend site, and prices are pretend too.</div>
    ) : null;
  }
  return (
    <div className="saboSeller-setup">
      {!can(status.connected ? "business" : "connect") ? (
        <div>eBay isn&apos;t set up yet. The approver does that here.</div>
      ) : status.connected ? (
        <PickPolicies onSaved={onChanged} />
      ) : (
        <SignIn comesBack={status.comes_back} onDone={onChanged} />
      )}
    </div>
  );
}

/** Also used to connect again, on Sabo's Operations page. ``comesBack``: eBay sends the new tab back to CARDLOT, which
 * finishes there. Otherwise a person pastes the address. */
export function SignIn({ comesBack = false, onDone }: { comesBack?: boolean; onDone: () => void }) {
  const [address, setAddress] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => (comesBack ? onConnected(onDone) : undefined), [comesBack, onDone]);
  const open = (fallback?: SignInFallback) =>
    run(async () => window.open((await startEbaySignIn(fallback)).url, "_blank", "noopener"));
  return (
    <>
      <b>Connect eBay, once, so I can list cards.</b>
      <button className="btn2" disabled={busy} onClick={() => open()}>
        {comesBack ? "Sign in on eBay ↗" : "1. Sign in on eBay ↗"}
      </button>
      {comesBack ? null : (
        <>
          <label>
            2. After you click Agree, copy the whole address of the page you land on and paste it here:
            <input className="in" value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <button
            className="btn"
            disabled={busy || address.trim() === ""}
            onClick={() => run(() => finishEbaySignIn(address), onDone)}
          >
            Connect
          </button>
        </>
      )}
      {error ? <div role="alert">{error}</div> : null}
      {error || comesBack ? (
        <>
          {comesBack ? <div>Did eBay refuse the sign-in? Then try one of these:</div> : null}
          <button className="btn2" disabled={busy} onClick={() => open("without_claims")}>
            Sign in without lost-mail claims ↗
          </button>
          <button className="btn2" disabled={busy} onClick={() => open("without_cancelling")}>
            Sign in without cancelling orders ↗
          </button>
          <button className="btn2" disabled={busy} onClick={() => open("basic")}>
            Sign in for listing only ↗
          </button>
          <div>
            Each of these also leaves out matching the listings you already have on eBay. With listing only, orders,
            payouts and messages to buyers stay by hand.
          </div>
        </>
      ) : null}
    </>
  );
}

const first = (choices: PolicyChoice[]) => choices[0]?.id ?? "";

function PickPolicies({ onSaved }: { onSaved: () => void }) {
  const choices = useLoad(loadListingChoices);
  const [picked, setPicked] = useState<Partial<ListingSettings>>({});
  const { busy, error, run } = useAction();
  if (!choices.data) return <div>{choices.error || "Reading your eBay policies…"}</div>;

  const { payment, returns, shipping, has_location } = choices.data;
  const settings: ListingSettings = {
    payment_policy_id: first(payment),
    return_policy_id: first(returns),
    shipping_policy_id: first(shipping),
    zip_code: "",
    ...picked,
  };
  const missing = [payment, returns, shipping].some((list) => list.length === 0);
  const select = (label: string, field: keyof ListingSettings, list: PolicyChoice[]) => (
    <label>
      <span className="lbl">{label}</span>
      <select
        className="in"
        value={settings[field]}
        onChange={(e) => setPicked({ ...picked, [field]: e.target.value })}
      >
        {list.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <b>eBay is connected. Which of your eBay policies should every listing use?</b>
      {missing ? (
        <div role="alert">
          eBay needs a saved payment, return and shipping policy first. Make them in your eBay account under Business
          policies, then{" "}
          <button className="btn2" onClick={choices.reload}>
            look again
          </button>
        </div>
      ) : null}
      {select("Shipping", "shipping_policy_id", shipping)}
      {select("Returns", "return_policy_id", returns)}
      {select("Payment", "payment_policy_id", payment)}
      {has_location ? null : (
        <label>
          <span className="lbl">ZIP code cards ship from</span>
          <input
            className="in"
            inputMode="numeric"
            value={settings.zip_code}
            onChange={(e) => setPicked({ ...picked, zip_code: e.target.value })}
          />
        </label>
      )}
      <button
        className="btn"
        disabled={busy || missing}
        onClick={() => run(() => saveListingSettings(settings), onSaved)}
      >
        Save
      </button>
      {error ? <div role="alert">{error}</div> : null}
    </>
  );
}
