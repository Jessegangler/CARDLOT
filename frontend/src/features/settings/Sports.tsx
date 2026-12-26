// Settings › My business: the sports the pick lists offer (#494). Only someone who may change the business settings
// sees it. A card keeps the sport it has, also when that sport is hidden here.

import { useState, type FormEvent } from "react";
import { useAction } from "../bookkeeping/useLoad";
import { SPORTS, type SportChoices } from "../inventory/cards/cardEditLogic";
import { saveSports } from "./businessApi";

// As long, and as many, as backend/cardlot/services/business_choices.py takes.
const NAME_LENGTH = 40;
const MOST_OWN = 20;

interface SportsProps {
  saved: SportChoices;
  say: (text: string) => void;
  reload: () => void;
}

export function Sports({ saved, say, reload }: SportsProps) {
  const saving = useAction();
  /** The choices as they are being changed, or null while they are as saved. */
  const [changed, setChanged] = useState<SportChoices | null>(null);
  const [typed, setTyped] = useState("");
  const { hidden, added } = changed ?? saved;
  const name = typed.trim();
  const taken = [...SPORTS.map((sport) => sport.name), ...added];
  const canAdd = added.length < MOST_OWN && name && !taken.some((each) => each.toLowerCase() === name.toLowerCase());

  const add = () => {
    setChanged({ hidden, added: [...added, name] });
    setTyped("");
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      await saveSports({ hidden, added });
      setChanged(null);
      say("Sports saved.");
    }, reload);
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Sports you sell (the others are left out of the pick lists)</b>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px" }}>
        {SPORTS.filter((sport) => sport.name).map((sport) => (
          <label key={sport.name}>
            <input
              type="checkbox"
              checked={!hidden.includes(sport.name)}
              onChange={(e) =>
                setChanged({
                  added,
                  hidden: e.target.checked ? hidden.filter((each) => each !== sport.name) : [...hidden, sport.name],
                })
              }
            />{" "}
            {sport.name}
          </label>
        ))}
      </div>
      {added.map((own) => (
        <div key={own} className="set-row">
          <span>{own}</span>
          <button
            type="button"
            className="btn2"
            aria-label={`Remove ${own}`}
            onClick={() => setChanged({ hidden, added: added.filter((each) => each !== own) })}
          >
            Remove
          </button>
        </div>
      ))}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <input
          aria-label="A sport of your own"
          placeholder="A sport of your own"
          maxLength={NAME_LENGTH}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="button" className="btn2" disabled={!canAdd} onClick={add}>
          Add the sport
        </button>
        <button className="btn" disabled={!changed || saving.busy}>
          Save sports
        </button>
      </div>
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </form>
  );
}
