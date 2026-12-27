// Someone else's cards kept by count and not one by one (#481): taking a pile in, and what became of it. They are sold with
// "Sell to a buyer", from the low-value piles. The rules live in the server's services/named_piles.py and low_value_cards.py.

import { useState, type FormEvent } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction } from "../../bookkeeping/useLoad";
import { giveTheirsBack, loseTheirs } from "../lowValue/lowValueApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { TheirPile } from "./consignmentApi";
import { countCards, type PileBoxes } from "./consignmentLogic";
import { FormEnd } from "./FormEnd";
import { DayBox, MoneyBox } from "./MoneyForms";

interface NewPileRowsProps {
  piles: PileBoxes[];
  change: (piles: PileBoxes[]) => void;
}

export function NewPileRows({ piles, change }: NewPileRowsProps) {
  const set = (key: string, changed: Partial<PileBoxes>) =>
    change(piles.map((pile) => (pile.key === key ? { ...pile, ...changed } : pile)));
  return (
    <>
      {piles.map((pile, index) => (
        <div key={pile.key} className="consign-line consign-pile-line">
          <input
            className="in"
            aria-label={`Name of pile ${index + 1}`}
            placeholder="Name, such as Mike's dollar box"
            maxLength={120}
            value={pile.name}
            onChange={(e) => set(pile.key, { name: e.target.value })}
          />
          <input
            className="in"
            aria-label={`Cards in pile ${index + 1}`}
            placeholder="How many"
            inputMode="numeric"
            value={pile.count}
            onChange={(e) => set(pile.key, { count: e.target.value })}
          />
          <input
            className="in"
            aria-label={`Asking price per card in pile ${index + 1}`}
            placeholder="Price per card"
            inputMode="decimal"
            value={pile.asking}
            onChange={(e) => set(pile.key, { asking: e.target.value })}
          />
          <button
            className="btn2"
            type="button"
            aria-label={`Remove pile ${index + 1}`}
            onClick={() => change(piles.filter((each) => each.key !== pile.key))}
          >
            ✕
          </button>
        </div>
      ))}
      <div className="consign-buttons">
        <button
          className="btn2"
          type="button"
          onClick={() => change([...piles, { key: crypto.randomUUID(), name: "", count: "", asking: "" }])}
        >
          + A pile kept by count
        </button>
      </div>
    </>
  );
}

interface TheirPileRowProps {
  pile: TheirPile;
  owner: string;
  today: string;
  /** The approver's own entries are posted at once; the others wait as drafts. */
  postNow: boolean;
  saved: (message: string) => void;
}

export function TheirPileRow({ pile, owner, today, postNow, saved }: TheirPileRowProps) {
  const [doing, setDoing] = useState<"back" | "lost" | null>(null);
  const done = (message: string) => {
    setDoing(null);
    saved(message);
  };
  const facts = [
    pile.sold || pile.owner_cents
      ? pile.price_cents === undefined || pile.owner_cents === undefined
        ? `${countCards(pile.sold)} sold`
        : `${countCards(pile.sold)} sold for ${formatCents(pile.price_cents)}, theirs ${formatCents(pile.owner_cents)}`
      : "",
    pile.given_back ? `${countCards(pile.given_back)} given back` : "",
    pile.lost
      ? `${countCards(pile.lost)} lost${pile.lost_owed_cents === undefined ? "" : `, we owe ${formatCents(pile.lost_owed_cents)}`}`
      : "",
  ].filter(Boolean);
  return (
    <div className="consign-pile" role="group" aria-label={pile.name}>
      <div className="consign-deal-head">
        <span>
          {pile.name}{" "}
          <span className="consign-note">
            {countCards(pile.left)} left
            {pile.asking_price_cents === null ? "" : `, asking ${formatCents(pile.asking_price_cents)} each`}
          </span>
        </span>
        <button className="btn2" hidden={!pile.left || !can("edit_cards")} onClick={() => setDoing("back")}>
          Give some back
        </button>
        <button className="btn2" hidden={!pile.left || !can("bulk_change")} onClick={() => setDoing("lost")}>
          Lost or damaged
        </button>
      </div>
      {facts.length ? <div className="consign-note">{facts.join(". ")}.</div> : null}
      {doing ? (
        <LeaveForm
          key={doing}
          isLost={doing === "lost"}
          {...{ pile, owner, today, postNow }}
          saved={done}
          close={() => setDoing(null)}
        />
      ) : null}
    </div>
  );
}

function LeaveForm({
  pile,
  owner,
  today,
  postNow,
  isLost,
  saved,
  close,
}: TheirPileRowProps & { isLost: boolean; close: () => void }) {
  const [count, setCount] = useState(isLost ? "" : String(pile.left));
  const [day, setDay] = useState(today);
  const [reason, setReason] = useState("");
  const [owed, setOwed] = useState("");
  const { busy, error, run } = useAction();
  const cards = parseCards(count);
  const cents = parseDollarsToCents(owed);
  const tooMany = (cards ?? 0) > pile.left ? `Only ${countCards(pile.left)} left.` : "";
  const ready =
    cards !== null && !tooMany && (!isLost || (reason.trim() !== "" && owed.trim() !== "" && cents !== null));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    const draft = postNow || !cents ? "" : " Draft for the approver.";
    void run(
      () =>
        isLost
          ? loseTheirs(pile.id, day, cards, reason.trim(), cents ?? 0, postNow)
          : giveTheirsBack(pile.id, day, cards),
      () =>
        saved(
          isLost
            ? `${countCards(cards)} marked lost. We owe ${owner} ${formatCents(cents ?? 0)}.${draft}`
            : `${countCards(cards)} given back to ${owner}.`,
        ),
    );
  };
  return (
    <form className="consign-form" onSubmit={submit} aria-label={isLost ? "Lost or damaged" : "Give some back"}>
      <div className="purchase-grid">
        <label>
          <span className="lbl">How many cards *</span>
          <input className="in" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
        </label>
        {isLost ? (
          <>
            <label>
              <span className="lbl">What happened *</span>
              <input className="in" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <MoneyBox label="What we owe them for all of these *" value={owed} change={setOwed} />
          </>
        ) : null}
        <DayBox label="Date *" value={day} change={setDay} />
      </div>
      <FormEnd
        error={tooMany || error}
        busy={busy || !ready}
        save={isLost ? "Mark as lost" : "Give them back"}
        close={close}
      />
    </form>
  );
}
