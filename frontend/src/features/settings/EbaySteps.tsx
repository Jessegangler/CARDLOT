// The steps of the eBay guides (#440) that need more than one box: where eBay's notices wait, the addresses to copy to
// eBay, signing in, and the policies every listing uses.

import { useEffect, useId, useState } from "react";
import { openServicePage } from "../../lib/openServicePage";
import { can } from "../../lib/whoIsIn";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import {
  finishEbaySignIn,
  loadEbayStatus,
  loadListingChoices,
  saveListingSettings,
  startEbaySignIn,
  type ListingSettings,
  type PolicyChoice,
  type SignInFallback,
} from "../inventory/saboSeller/saboSellerApi";
import { onConnected } from "../sabo/ebayReturn";
import type { OwnStepProps } from "./ConnectionGuide";
import { loadEbayNotices, saveEbayNotices } from "./connectionsApi";
import { CopyRow } from "./CopyRow";

const PAGE_AFTER_SIGN_IN = "/ebay-connected"; // ebayReturn.ts

/** Once: where the receiver of eBay's notices is (receiver/README.md), unless CARDLOT knows it already. */
export function WhereNoticesWait({ right }: OwnStepProps) {
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  const known = useLoad(() => loadEbayNotices().catch(() => null));
  const addressId = useId();
  const passwordId = useId();
  if (known.loading) return <p>Looking…</p>;
  if (known.data) {
    return (
      <div className="guide-box">
        <b role="status">✓ The mailbox is there already.</b>
        <button className="btn" onClick={right}>
          Go on
        </button>
      </div>
    );
  }
  return (
    <form
      className="guide-box"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => saveEbayNotices(address, password), right);
      }}
    >
      <label className="lbl" htmlFor={addressId}>
        Address of the mailbox
      </label>
      <input
        id={addressId}
        className="in"
        placeholder="https://cardlot-ebay-notices.….workers.dev"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
      />
      <label className="lbl" htmlFor={passwordId}>
        Its password
      </label>
      <input
        id={passwordId}
        className="in"
        type="password"
        autoComplete="off"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <ErrorNote text={error} />
      <button className="btn" type="submit" disabled={busy || !address.trim() || !password.trim()}>
        {busy ? "Checking…" : "Check the mailbox"}
      </button>
    </form>
  );
}

export function NoticesToCopy() {
  const { data, error } = useLoad(loadEbayNotices);
  if (!data) return <p>{error || "Loading…"}</p>;
  return (
    <div className="guide-box">
      <CopyRow label="Notification Endpoint URL" text={data.address} />
      <CopyRow label="Verification token" text={data.verification_token} />
    </div>
  );
}

/** What goes in "Auth Accepted URL" and "Auth Declined URL". eBay only takes an https address, which a CARDLOT on one
 * computer doesn't have. */
export function AddressesAfterSignIn() {
  const { data } = useLoad(loadEbayStatus);
  if (!data) return null;
  if (data.comes_back) {
    return (
      <div className="guide-box">
        <CopyRow label="For both addresses, accepted and declined" text={window.location.origin + PAGE_AFTER_SIGN_IN} />
      </div>
    );
  }
  return (
    <p>
      In “Auth Accepted URL” and “Auth Declined URL” goes the address of any page of your own website that begins with
      https. You land there after you sign in, and nothing has to be on it about eBay.
    </p>
  );
}

const WITHOUT: [SignInFallback, string][] = [
  ["without_claims", "Sign in without lost-mail claims"],
  ["without_cancelling", "Sign in without cancelling orders"],
  ["basic", "Sign in for listing only"],
];

/** Online, eBay sends the new tab back to CARDLOT, which finishes there. Otherwise a person pastes the address. */
export function EbaySignIn({ right }: OwnStepProps) {
  const [address, setAddress] = useState("");
  const { busy, error, run } = useAction();
  const comesBack = useLoad(loadEbayStatus).data?.comes_back;
  const id = useId();
  useEffect(() => (comesBack ? onConnected(right) : undefined), [comesBack, right]);
  const open = (without?: SignInFallback) =>
    void run(() => openServicePage((beforeAsking) => startEbaySignIn(without, beforeAsking)));
  return (
    <>
      <div className="guide-buttons">
        <button className="btn" disabled={busy} onClick={() => open()}>
          Sign in on eBay ↗
        </button>
      </div>
      {comesBack === false ? (
        <form
          className="guide-box"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => finishEbaySignIn(address), right);
          }}
        >
          <label className="lbl" htmlFor={id}>
            Address of the page you land on
          </label>
          <div className="guide-box-row">
            <input
              id={id}
              className="in"
              autoComplete="off"
              placeholder="https://…?code=…"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
            <button className="btn" type="submit" disabled={busy || !address.trim()}>
              Connect
            </button>
          </div>
        </form>
      ) : null}
      <ErrorNote text={error} />
      <details className="guide-stuck">
        <summary>eBay refused the sign-in</summary>
        <p>
          Then eBay doesn&apos;t allow CARDLOT everything yet. Try these from the top. Each one leaves a bit more to do
          by hand, and none of them can match the listings you already have on eBay.
        </p>
        <div className="guide-buttons">
          {WITHOUT.map(([without, label]) => (
            <button key={without} className="btn2" disabled={busy} onClick={() => open(without)}>
              {label} ↗
            </button>
          ))}
        </div>
        <p>With listing only, orders, payouts and messages to buyers stay by hand.</p>
      </details>
    </>
  );
}

const first = (choices: PolicyChoice[]) => choices[0]?.id ?? "";

export function PickPolicies({ right }: OwnStepProps) {
  const choices = useLoad(loadListingChoices);
  const [picked, setPicked] = useState<Partial<ListingSettings>>({});
  const { busy, error, run } = useAction();
  if (!can("business")) return <p>eBay is connected. Ask the owner to choose the policies.</p>;
  if (!choices.data) {
    return choices.error ? (
      <>
        <ErrorNote text={choices.error} />
        <LookAgain again={choices.reload} />
      </>
    ) : (
      <p>Reading your eBay policies…</p>
    );
  }
  const { payment, returns, shipping, usual_shipping_id, has_location } = choices.data;
  const settings: ListingSettings = {
    payment_policy_id: first(payment),
    return_policy_id: first(returns),
    shipping_policy_id: usual_shipping_id || first(shipping),
    zip_code: "",
    ...picked,
  };
  const missing = [
    ["shipping", shipping],
    ["return", returns],
    ["payment", payment],
  ].flatMap(([name, list]) => (list.length ? [] : [name as string]));
  const pick = (label: string, field: keyof ListingSettings, list: PolicyChoice[]) => (
    <label>
      <span className="lbl">{label}</span>
      <select
        className="in"
        value={settings[field]}
        onChange={(event) => setPicked({ ...picked, [field]: event.target.value })}
      >
        {list.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </select>
    </label>
  );
  if (missing.length) {
    return (
      <div className="guide-box" role="alert">
        <b>Your eBay account has no {missing.join(" and no ")} policy yet.</b>
        <p>Press “Create policy” on eBay&apos;s page for each one, save it, and come back.</p>
        <LookAgain again={choices.reload} />
      </div>
    );
  }
  return (
    <div className="guide-box">
      {pick("Shipping policy", "shipping_policy_id", shipping)}
      {pick("Return policy", "return_policy_id", returns)}
      {pick("Payment policy", "payment_policy_id", payment)}
      {has_location ? null : (
        <label>
          <span className="lbl">ZIP code cards ship from</span>
          <input
            className="in"
            inputMode="numeric"
            value={settings.zip_code}
            onChange={(event) => setPicked({ ...picked, zip_code: event.target.value })}
          />
        </label>
      )}
      <ErrorNote text={error} />
      <button className="btn" disabled={busy} onClick={() => void run(() => saveListingSettings(settings), right)}>
        Use these
      </button>
    </div>
  );
}

function LookAgain({ again }: { again: () => void }) {
  return (
    <div className="guide-buttons">
      <button className="btn2" onClick={again}>
        Look again
      </button>
    </div>
  );
}
