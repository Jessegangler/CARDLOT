// Pull a card out: one low-value card gets logged on its own, on the same boxes as new inventory, pictures included. Its
// cost comes out of the pile and out of its lot's part, so the lot still costs the same. When it is sold already, the
// sale is saved with it.

import { can } from "../../../lib/whoIsIn";
import { useState } from "react";
import { Overlay } from "../../../lib/Overlay";
import { useEscapeToClose } from "../../../lib/useEscape";
import { useAction } from "../../bookkeeping/useLoad";
import { useSalesTaxOn } from "../../settings/useSalesTaxOn";
import { todayLocal } from "../../performance/dateRange";
import type { Lot } from "../../performance/performanceApi";
import { CardBasics, CardMore, ScanNote } from "../addCards/CardEntryFields";
import { entryProblems, newEntry, purchaseCard, type CardEntry } from "../addCards/cardEntryLogic";
import { savePictures } from "../addCards/cardScanApi";
import "../inventory.css";
import { requestCard } from "../purchase/purchaseApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { FeeBox } from "../sale/FeeBox";
import { buildSalePreview, feeText, readSaleFee, waysToBePaid, type SalePayment } from "../sale/saleLogic";
import { NameBox } from "../suggest/FormBoxes";
import { Field } from "./FormCard";
import { LotSelect } from "./LotSelect";
import { pullCardOut, type LowValueCards } from "./lowValueApi";
import { amountText, mostItCanCost, startingCost, withLowValue } from "./lowValueLogic";

interface PullCardModalProps {
  pool: LowValueCards;
  lots: Lot[];
  startLot?: string;
  /** Only the approver's sales post at once. */
  canPost: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function PullCardModal({ pool, lots, startLot = "", canPost, onSaved, onClose }: PullCardModalProps) {
  useEscapeToClose(onClose);
  const priced = (entry: CardEntry, lot: Lot | null): CardEntry => {
    const cost = startingCost(pool, lot);
    return { ...entry, price: cost === null ? "" : amountText(cost) };
  };
  const find = (name: string) => lots.find((each) => each.lot === name) ?? null;
  const [lotName, setLotName] = useState(startLot);
  const [entry, setEntry] = useState<CardEntry>(() => priced(newEntry(), find(startLot)));
  const [boughtOn, setBoughtOn] = useState("");
  const [sold, setSold] = useState(false);
  const [price, setPrice] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [payment, setPayment] = useState<SalePayment>("show_cash");
  /** The fee they kept, or null for the usual one. */
  const [fee, setFee] = useState<string | null>(null);
  const [date, setDate] = useState(todayLocal);
  const taxOn = useSalesTaxOn(sold ? date : "");
  // Our own state until someone types another.
  const [typedState, setBuyerState] = useState<string | null>(null);
  const buyerState = typedState ?? taxOn.homeState;
  const { busy, error, run } = useAction();

  const lot = find(lotName);
  const cost = entry.price.trim() ? parseDollarsToCents(entry.price) : null;
  const most = mostItCanCost(pool, lot);
  const card = purchaseCard(entry);
  const sale = buildSalePreview({
    buyerName,
    buyerState,
    shipping: "",
    tax: taxOn.ruleFor(buyerState),
    cards: [{ cardId: 0, serial: "The card", description: card.description, price }],
  });
  const keptFee = readSaleFee(payment, feeText(payment, fee, sale.totalCents), sale.totalCents);
  // One from the pile can have cost less than a cent. With a buyer waiting, the player and sport can come later.
  const canWait = sold ? ["price", "player", "sport"] : ["price"];
  const missing = entryProblems(entry).filter((each) => !canWait.includes(each));
  // Someone who may not see costs isn't asked for one: the server gives the card the average (#582).
  const asksCost = can("see_cost");
  if (asksCost && cost === null) missing.push("cost");
  const where = lot ? "in low-value cards from this lot" : pool.pile_id ? "in this pile" : "without a lot";
  const problems = [
    ...(missing.length ? [`Still needs: ${missing.join(", ")}.`] : []),
    ...(asksCost && cost !== null && cost > most ? [`Only ${formatCents(most)} is left ${where}.`] : []),
    ...(sold ? [...sale.problems, ...(keptFee.problem ? [keptFee.problem] : [])] : []),
    ...(taxOn.error ? [taxOn.error] : []),
  ];

  const pickLot = (name: string) => {
    setLotName(name);
    setEntry(priced(entry, find(name)));
  };
  const save = () =>
    run(async () => {
      const made = await pullCardOut({
        move_date: sold ? date : todayLocal(),
        card: requestCard(card),
        lot: lotName,
        pile_id: pool.pile_id,
        bought_on: boughtOn || null,
        sale: sold
          ? {
              price_cents: sale.cardsCents,
              payment_method: payment,
              buyer_state: buyerState.trim().toUpperCase(),
              reference: `Direct sale to ${buyerName.trim()}`,
              post_now: canPost,
              fee_cents: keptFee.cents,
            }
          : null,
      });
      const warnings = await savePictures([entry], [{ id: made.card_id, serial: made.serial }]);
      const done = sold
        ? `${made.serial} is logged and sold for ${formatCents(sale.cardsCents)}.`
        : `${made.serial} is in the inventory now.`;
      onSaved([done, ...warnings].join(" "));
    });

  return (
    <Overlay label="Pull a card out">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Pull a card out</h2>
          <button className="btn2" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="low-value-intro">
          One low-value card becomes a card of its own. Its cost comes out of the pile, so nothing is booked.
        </div>
        <div className="purchase-grid">
          {pool.pile_id ? null : (
            <LotSelect
              label="Which lot is it from?"
              none="No known lot"
              lots={withLowValue(lots)}
              value={lotName}
              onPick={pickLot}
            />
          )}
          {lot?.bought_on ? null : (
            <Field label="Date bought, if you know" type="date" value={boughtOn} onChange={setBoughtOn} />
          )}
        </div>
        <ScanNote entry={entry} />
        <div className="entry-grid">
          <CardBasics
            entry={entry}
            name="Card"
            change={setEntry}
            askCount={false}
            priceLabel={asksCost ? "Its cost" : undefined}
          />
        </div>
        <div className="low-value-intro" hidden={!asksCost}>
          {lot && startingCost(pool, lot) === null
            ? "Nobody counted this lot's low-value cards, so type what this one cost."
            : "The cost starts at the average per card. You can change it."}{" "}
          {formatCents(most)} is left.
        </div>
        <CardMore entry={entry} name="Card" change={setEntry} startOpen={false} />

        <label className="purchase-check" hidden={!can("sell")}>
          <input type="checkbox" checked={sold} onChange={(e) => setSold(e.target.checked)} />
          <span>It's sold already. Save the sale too</span>
        </label>
        {sold ? (
          <>
            <div className="purchase-grid">
              <Field label="Sold for *" value={price} onChange={setPrice} placeholder="$0.00" />
              <NameBox
                kind="buyer"
                label="Buyer *"
                value={buyerName}
                onChange={setBuyerName}
                placeholder="Name or handle"
              />
              <Field label="Buyer's state *" value={buyerState} onChange={setBuyerState} placeholder="Two letters" />
              <label>
                <span className="lbl">Paid with *</span>
                <select
                  className="in"
                  value={payment}
                  onChange={(e) => {
                    setPayment(e.target.value as SalePayment);
                    setFee(null);
                  }}
                >
                  {waysToBePaid().map(([method, label]) => (
                    <option key={method} value={method}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <FeeBox payment={payment} totalCents={sale.totalCents} typed={fee} setTyped={setFee} />
              <Field label="Date sold *" type="date" value={date} onChange={setDate} />
            </div>
            <div className="low-value-intro">
              The buyer pays {formatCents(sale.totalCents)}
              {sale.taxCents ? `, ${formatCents(sale.taxCents)} of it sales tax` : ""}. At a card show, use Show mode
              instead.
            </div>
          </>
        ) : null}

        {problems.map((problem) => (
          <div key={problem} className="purchase-error">
            {problem}
          </div>
        ))}
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
        <div className="purchase-actions">
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={busy || problems.length > 0 || entry.scan === "reading" || (sold && !date)}
            onClick={save}
          >
            {busy ? "Saving…" : sold ? "Log it and save the sale" : "Log the card"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
