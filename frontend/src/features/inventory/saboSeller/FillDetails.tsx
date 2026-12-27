/** The details eBay needs that the card doesn't have yet, typed in the listing form and saved on the card (#228). */

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { offeredSports } from "../cards/cardEditLogic";
import { TEXT_FACT_FIELDS } from "../cards/cardFacts";
import { saveCard } from "../cards/cardsApi";
import type { CardKind } from "../cards/kinds";

interface FillDetailsProps {
  cardId: number;
  /** Which sports or games are offered. */
  kind: CardKind;
  toFill: { field: string; label: string }[];
  onSaved: () => void;
}

export function FillDetails({ cardId, kind, toFill, onSaved }: FillDetailsProps) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const { busy, error, run } = useAction();
  const filled = toFill.flatMap(({ field }) => (typed[field]?.trim() ? [[field, typed[field].trim()]] : []));
  const save = () => void run(() => saveCard(cardId, Object.fromEntries(filled)), onSaved);
  if (!toFill.length) return null;
  return (
    <div className="saboSeller-fill">
      {toFill.map(({ field, label }) => {
        const fact = TEXT_FACT_FIELDS.find((each) => each.name === field);
        const box = {
          className: "in",
          value: typed[field] ?? "",
          onChange: (e: { target: { value: string } }) => setTyped({ ...typed, [field]: e.target.value }),
        };
        return (
          <label key={field}>
            <span className="lbl">{label}</span>
            {field === "sport" ? (
              <select {...box}>
                <option value="">Pick one</option>
                {offeredSports(typed[field], kind)
                  .filter(({ name }) => name)
                  .map(({ name }) => (
                    <option key={name}>{name}</option>
                  ))}
              </select>
            ) : (
              <input
                {...box}
                maxLength={fact?.maxLength}
                placeholder={fact?.placeholder}
                onKeyDown={(e) => e.key === "Enter" && filled.length > 0 && save()}
              />
            )}
          </label>
        );
      })}
      <button className="btn2" disabled={busy || !filled.length} onClick={save}>
        Save on the card
      </button>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
