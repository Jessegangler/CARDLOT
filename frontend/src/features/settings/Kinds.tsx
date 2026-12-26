// Settings › My business: what the business sells (#436), so the forms ask only what fits. A card keeps what it is, also
// when that is no longer ticked here.

import { useAction } from "../bookkeeping/useLoad";
import { KINDS, KIND_WORDS, type CardKind } from "../inventory/cards/kinds";
import { saveKinds } from "./businessApi";

const MORE: Partial<Record<CardKind, string>> = { game: "such as Pokémon or Magic", other: "such as Marvel" };

interface KindsProps {
  saved: string[];
  say: (text: string) => void;
  reload: () => void;
}

export function Kinds({ saved, say, reload }: KindsProps) {
  const { busy, error, run } = useAction();
  const toggle = (kind: CardKind) => {
    const next = KINDS.filter((each) => saved.includes(each) !== (each === kind));
    void run(async () => {
      await saveKinds(next);
      say("What you sell is saved.");
    }, reload);
  };
  return (
    <section className="card set-card" aria-label="What you sell">
      <b>What you sell (the forms for cards ask only what fits)</b>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px" }}>
        {KINDS.map((kind) => (
          <label key={kind}>
            <input
              type="checkbox"
              checked={saved.includes(kind)}
              disabled={busy || (saved.length === 1 && saved[0] === kind)}
              onChange={() => toggle(kind)}
            />{" "}
            {KIND_WORDS[kind]}
            {MORE[kind] ? `, ${MORE[kind]}` : ""}
          </label>
        ))}
      </div>
      {error ? (
        <div role="alert" className="set-error">
          {error}
        </div>
      ) : null}
    </section>
  );
}
