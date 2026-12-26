// Home: a sticky note for each lost card whose claim is still to be filed, on the board of who files it. Yellow while it is too soon
// to file and red once it can be. Clicking one opens the lost cards. It goes away when the claim is filed, or when the
// card comes back.

import { goTo } from "../../lib/goTo";
import { canBePicked, nameOf } from "../../lib/team";
import { claimDue } from "../inventory/returns/lostCardLogic";
import type { LostCard } from "../inventory/returns/lostCardsApi";
import { todayLocal } from "../performance/dateRange";
import "../performance/recap/recap.css";

interface ClaimNotesProps {
  lost: LostCard[];
  /** Whose board this is. A claim that is nobody's in particular, or of someone who left, shows on every board. */
  person: string;
  /** Only the owner of a board opens its notes. The others see them, but can't click them. */
  canOpen: boolean;
}

export function ClaimNotes({ lost, person, canOpen }: ClaimNotesProps) {
  const toFile = lost.flatMap((card) => {
    if (card.owner !== person && canBePicked(card.owner ?? "")) return [];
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
            title={canOpen ? `${card.serial} ${card.description}` : `Only ${nameOf(person)} can open this.`}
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
