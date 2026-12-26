// Every lost card on the Returns and lost cards tab: mark one lost in the mail, keep its claim up to date, and put it
// back when it turns up after all. A claim that is still to be filed is also a sticky note on Home (home/ClaimNotes.tsx).

import { uses } from "../../../lib/features";
import { useState, type ReactNode } from "react";
import { nameOf, teamToPick } from "../../../lib/team";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { dayLabel, todayLocal } from "../../performance/dateRange";
import { cardLink, useCardSaved } from "../cards/cardLink";
import { Field, FormCard } from "../lowValue/FormCard";
import { claimDue, claimStatus } from "./lostCardLogic";
import { NotReceivedList } from "./NotReceived";
import { loadLostCards, postCameBack, postLostInMail, saveClaim, type Claim, type LostCard } from "./lostCardsApi";

const CLAIM_HELP =
  "https://www.ebay.com/help/selling/shipping-items/setting-shipping-options/ebay-standard-envelope?id=5308";

/** A sale from before CARDLOT can be in the books through the Xero history, and nothing is booked here. */
const CHECK_BOOKS = "If its sale is in the books, its cost still has to go back there.";

interface LostCardsProps {
  /** Something about the inventory changed, with the words to tell it in. */
  onSaved: (message: string) => void;
}

interface LostCardsTabProps extends LostCardsProps {
  /** The partner who is signed in. Claims of cards they mark lost are theirs to file, unless they pick someone else. */
  me: string;
}

export function LostCards({ me, onSaved }: LostCardsTabProps) {
  const [adding, setAdding] = useState(false);
  const lost = useLoad(loadLostCards);
  useCardSaved(lost.reload);
  const saved = (message: string) => {
    setAdding(false);
    lost.reload();
    onSaved(message);
  };
  return (
    <>
      {adding ? <LostInMailForm me={me} onSaved={saved} onClose={() => setAdding(false)} /> : null}
      <section className="card" aria-label="Lost cards">
        <div className="returns-sale-head">
          <span className="lbl">Lost cards</span>
          <button className="btn" hidden={!can("bulk_change")} onClick={() => setAdding(true)}>
            A card got lost in the mail
          </button>
        </div>
        <div className="low-value-intro">
          For cards we sold that never reached the buyer. One that got lost or damaged while we still had it is a
          write-off, at the top of this page.
        </div>
        {uses("ebay") ? (
          <div className="low-value-intro">
            A card sent by eBay standard envelope is covered up to $20: file from 30 to 90 days after shipping. Have
            ready the tracking number, the item number, and screenshots of the order details and the buyer's message.{" "}
            <a href={CLAIM_HELP} target="_blank" rel="noreferrer">
              File a claim at eBay
            </a>
          </div>
        ) : null}
        {uses("ebay") ? <NotReceivedList /> : null}
        <Problem text={lost.error} />
        {lost.data?.map((card) => (
          <LostCardRow key={card.card_id} card={card} onSaved={saved} onClaimSaved={lost.reload} />
        ))}
        {lost.data?.length === 0 ? <div className="low-value-intro">No lost cards.</div> : null}
      </section>
    </>
  );
}

function LostInMailForm({ me, onSaved, onClose }: LostCardsTabProps & { onClose: () => void }) {
  const [owner, setOwner] = useState(teamToPick().some((member) => member.id === me) ? me : "");
  const [serial, setSerial] = useState("");
  const [shippedOn, setShippedOn] = useState("");
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      const card = await postLostInMail(serial, shippedOn, owner);
      onSaved(
        `${card.serial} is marked Lost. A note to file the claim is on ${owner ? `${nameOf(owner)}'s` : "everyone's"} board.`,
      );
    });
  return (
    <FormCard
      title="A card got lost in the mail"
      saveLabel="Mark it lost"
      canSave={serial.trim() !== "" && shippedOn !== "" && shippedOn <= todayLocal()}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="low-value-intro">Its sale stops counting in Performance, because the buyer gets a refund.</div>
      <div className="purchase-grid">
        <Field label="Serial *" value={serial} onChange={setSerial} placeholder="CL-000412" />
        <Field label="Day it shipped *" type="date" value={shippedOn} onChange={setShippedOn} />
        <label>
          <span className="lbl">Who files the claim</span>
          <OwnerSelect owner={owner} change={setOwner} />
        </label>
      </div>
    </FormCard>
  );
}

interface LostCardRowProps extends LostCardsProps {
  card: LostCard;
  onClaimSaved: () => void;
}

function LostCardRow({ card, onSaved, onClaimSaved }: LostCardRowProps) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const due = claimDue(card, todayLocal());
  const claimButton = (claim: Claim, label: string): ReactNode => (
    <button
      className="btn2"
      disabled={busy}
      onClick={() => run(() => saveClaim(card.card_id, { claim }), onClaimSaved)}
    >
      {label}
    </button>
  );
  const putBack = () =>
    run(async () => {
      const { status } = await postCameBack(card.card_id);
      setAsking(false);
      onSaved(
        status === "lost"
          ? `${card.serial} is noted as back. Its cost still has to go back in the books.`
          : `${card.serial} is back in stock, ${status === "listed" ? "Listed" : "on Hold"}. ${CHECK_BOOKS}`,
      );
    });
  return (
    <div className="returns-sale">
      <div className="returns-item">
        <span className="returns-item-name" {...cardLink({ id: card.card_id, title: card.description })}>
          <span className="card-table-serial">{card.serial}</span> {card.description}
        </span>
        <span className={due && due.state !== "early" ? "chip returns-waiting" : "chip"}>
          {claimStatus(card, todayLocal())}
        </span>
      </div>
      {due && !can("bulk_change") ? (
        <div className="low-value-intro">
          {card.shipped_on ? `Shipped ${dayLabel(card.shipped_on, true)}. ` : ""}
          {nameOf(card.owner ?? "") || "Everyone"} files the claim.
        </div>
      ) : null}
      <div className="returns-buttons" hidden={!can("bulk_change")}>
        {card.came_back_on ? null : (
          <button className="btn2" disabled={busy} onClick={() => setAsking(true)}>
            This card was returned
          </button>
        )}
        {due ? (
          <>
            {claimButton("filed", "I filed the claim")}
            {claimButton("not_paid", "No claim for this one")}
            <label className="returns-shipped">
              <span className="lbl">Shipped</span>
              <input
                className="in"
                type="date"
                value={card.shipped_on ?? ""}
                max={todayLocal()}
                onChange={(e) => {
                  const shipped_on = e.target.value;
                  if (shipped_on) run(() => saveClaim(card.card_id, { shipped_on }), onClaimSaved);
                }}
              />
            </label>
            <label className="returns-shipped">
              <span className="lbl">Who files it</span>
              <OwnerSelect
                owner={card.owner ?? ""}
                change={(owner) => run(() => saveClaim(card.card_id, { owner }), onClaimSaved)}
              />
            </label>
          </>
        ) : null}
        {card.claim === "filed" && !card.came_back_on ? (
          <>
            {claimButton("paid", "We got the money")}
            {claimButton("not_paid", "It was turned down")}
          </>
        ) : null}
      </div>
      {asking ? (
        <div className="returns-confirm">
          <span>
            Do we have {card.description || card.serial} again? It goes back in stock. {CHECK_BOOKS}
          </span>
          <button className="btn" disabled={busy} onClick={putBack}>
            {busy ? "Saving…" : "Yes, we have it"}
          </button>
          <button className="btn2" disabled={busy} onClick={() => setAsking(false)}>
            No
          </button>
        </div>
      ) : null}
      <Problem text={error} />
    </div>
  );
}

/** The reminder goes on this partner's board on Home. */
function OwnerSelect({ owner, change }: { owner: string; change: (owner: string) => void }) {
  return (
    <select className="in" value={owner} onChange={(e) => change(e.target.value)}>
      <option value="">Everyone</option>
      {[...new Set([...teamToPick().map(({ id }) => id), owner])].filter(Boolean).map((id) => (
        <option key={id} value={id}>
          {nameOf(id)}
        </option>
      ))}
    </select>
  );
}

function Problem({ text }: { text: string }) {
  return text ? (
    <div role="alert" className="purchase-error">
      {text}
    </div>
  ) : null;
}
