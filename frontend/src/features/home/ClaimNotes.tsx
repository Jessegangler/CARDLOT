// Home: a sticky note on Jaren's board for each lost card whose claim is still to be filed. Yellow while it is too soon
// to file and red once it can be. Clicking one opens the lost cards. It goes away when the claim is filed, or when the
// card comes back.

import { goTo } from "../../lib/goTo";
import { useLoad } from "../bookkeeping/useLoad";
import { claimDue } from "../inventory/returns/lostCardLogic";
import { loadLostCards } from "../inventory/returns/lostCardsApi";
import { todayLocal } from "../performance/dateRange";
import "../performance/recap/recap.css";

/** The partner who sends the cards and files the claims. */
export const CLAIMS_PARTNER = "Jaren";

/** `canOpen`: only the owner of a board opens its notes. The others see them, but can't click them. */
export function ClaimNotes({ canOpen }: { canOpen: boolean }) {
  const lost = useLoad(loadLostCards);
  const toFile = (lost.data ?? []).flatMap((card) => {
    const due = claimDue(card, todayLocal());
    return due ? [{ card, due }] : [];
  });
  if (!toFile.length) return null;
  return (
    <div className="recap-notes">
      {toFile.map(({ card, due }) => (
        <div key={card.card_id} className={`recap-note recap-note-${due.state === "early" ? "yellow" : "red"}`}>
          <button
            className="recap-note-open"
            title={canOpen ? `${card.serial} ${card.description}` : `Only ${CLAIMS_PARTNER} can open this.`}
            disabled={!canOpen}
            onClick={() => goTo({ screen: "inventory", tab: "returns" })}
          >
            <span>📮 Lost card claim</span>
            <b className="claim-note-card">{card.description || card.serial}</b>
            <span>{due.text}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
