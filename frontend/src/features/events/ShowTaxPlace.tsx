// Which sales tax a card show charges (#431): that of the state it is in, or of a town or show with a rate of its own.
// Nobody has to pick at home. It is fixed once something is sold or traded there.

import { collectsSalesTax } from "../../lib/salesTax";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import { loadSalesTaxOn } from "../settings/salesTaxApi";
import { STATES } from "../settings/states";
import type { Update } from "./CardShowPage";
import { setTaxPlace } from "./eventsApi";

export function ShowTaxPlace({ show, update }: { show: OpenShow; update: Update }) {
  const isFixed = show.sales.length > 0 || (show.buys ?? []).some((buy) => buy.cards_out.length > 0);
  if (!collectsSalesTax() || isFixed || !can("sell")) return null;
  return <PickPlace show={show} update={update} />;
}

function PickPlace({ show, update }: { show: OpenShow; update: Update }) {
  const tax = useLoad(() => loadSalesTaxOn(show.show_date), show.show_date);
  const { busy, error, run } = useAction();
  if (!tax.data) return null;
  const { home_state: home, rules } = tax.data;
  const without = STATES.filter((state) => !rules.some((rule) => rule.state === state));
  const pick = (value: string) => {
    const [state, place] = value.split("|");
    void run(() => update(() => setTaxPlace(show.id, state === home ? "" : state, place)));
  };
  return (
    <label>
      <span className="lbl">Sales tax at this show</span>
      <select
        className="in"
        value={`${show.tax_state || home}|${show.tax_place}`}
        disabled={busy}
        onChange={(event) => pick(event.target.value)}
      >
        {home ? null : <option value="|">Pick the state</option>}
        {rules.map(({ state, place, percent }) => (
          <option key={`${state}|${place}`} value={`${state}|${place}`}>
            {place ? `${place}, ${state}` : state}: {percent}%
          </option>
        ))}
        {without.map((state) => (
          <option key={state} value={`${state}|`}>
            {state}: you collect none
          </option>
        ))}
      </select>
      {error ? (
        <span role="alert" className="purchase-error">
          {error}
        </span>
      ) : null}
    </label>
  );
}
