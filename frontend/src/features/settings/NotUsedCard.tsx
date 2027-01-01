// What the business said it doesn't use (#440, #492), so "We don't use this" on a note can be taken back here.

import { uses, type Feature } from "../../lib/features";
import { switchFeature } from "../../lib/featureSwitch";
import { can } from "../../lib/whoIsIn";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction } from "../bookkeeping/useLoad";

const ON_THIS_PAGE: [Feature, string][] = [
  ["bank", "Your bank"],
  ["ebay", "eBay"],
  ["whatnot", "Whatnot"],
  ["youtube", "YouTube"],
  ["paypal", "PayPal files"],
  ["venmo", "Venmo files"],
];

export function NotUsedCard({ changed }: { changed: () => void }) {
  const { busy, error, run } = useAction();
  const hidden = ON_THIS_PAGE.filter(([key]) => !uses(key));
  if (!can("business") || hidden.length === 0) return null;
  return (
    <section className="card connection-card" aria-label="What you don't use">
      <h3>What you don&apos;t use</h3>
      <p className="set-about">These are hidden in all of CARDLOT. Nothing of them was deleted.</p>
      <ul className="connections-lines">
        {hidden.map(([key, name]) => (
          <li key={key}>
            <span className="connection-words">{name}</span>
            <button className="btn2" disabled={busy} onClick={() => void run(() => switchFeature(key, true), changed)}>
              Use it again
            </button>
          </li>
        ))}
      </ul>
      <ErrorNote text={error} />
    </section>
  );
}
