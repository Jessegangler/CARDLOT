// Sell to a buyer (flowchart B4 A, #272): a buyer agrees in a DM and pays by PayPal, Venmo or Zelle, or pays cash in
// person. One page, in the order it happens: buyer, cards, prices and shipping, how they pay, invoice, paid. What is
// missing is said at its own step, and the total, tax, fee and our profit stay in view (the profit never on the
// invoice). "Save, waiting for payment" keeps it for every partner and books nothing. "Paid" books it: posted at once
// when Jesse saves it, a Draft for Jesse otherwise.
// The rules live in saleLogic.ts; the requests in saleApi.ts (BACKEND notes there).

import { useState, type ReactNode } from "react";
import { cardLink } from "../cards/cardLink";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { LookOnly } from "../../../lib/LookOnly";
import { isPlace, placeOf, placesToSell } from "../../../lib/places";
import { collectsSalesTax } from "../../../lib/salesTax";
import { useEscapeToClose } from "../../../lib/useEscape";
import { can } from "../../../lib/whoIsIn";
import { feeCents, splitNote } from "../consignment/consignmentLogic";
import "../inventory.css";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { NameBox } from "../suggest/FormBoxes";
import { money } from "../../bookkeeping/format";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadBusiness, NO_NAME } from "../../settings/businessApi";
import { useSalesTaxOn } from "../../settings/useSalesTaxOn";
import { BusinessLogo } from "../../settings/BusinessLogo";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { loadCard, type CardRow } from "../cards/cardsApi";
import { FrontPicture } from "../cards/FrontPicture";
import { loadLowValueCards } from "../lowValue/lowValueApi";
import { costOf, parseCards, withCost } from "../lowValue/lowValueLogic";
import { todayLocal } from "../../performance/dateRange";
import { FeeBox } from "./FeeBox";
import { FeesToAdd } from "./FeesToAdd";
import {
  buildDirectSaleRequest,
  cancelWaiting,
  loadWaiting,
  markWaitingPaid,
  postDirectSale,
  saveWaiting,
  type WaitingSale,
} from "./saleApi";
import {
  buildSalePreview,
  fromPileOf,
  howToPay,
  invoiceText,
  feeText,
  keepsFee,
  saleCardOf,
  saleProfit,
  sellableCards,
  type PileCards,
  type SaleCard,
  type SoldThrough,
  type SaleStep,
  taxThrough,
  waysToBePaid,
} from "./saleLogic";

/** "today", "1 day", "3 days": how long a sale has waited. */
function daysSince(created: string, now: number): string {
  const days = Math.floor((now - new Date(created).getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

export function NewSaleModal({ v }: ViewProps) {
  useEscapeToClose(v.closeSale);
  // Without "sell" this window is only to look at the sales that wait for payment or for their fee.
  const mayOnlyLook = !can("sell");
  const [buyerName, setBuyerName] = useState("");
  const [date, setDate] = useState(todayLocal);
  const taxOn = useSalesTaxOn(date);
  // Our own state until someone types another.
  const [typedState, setBuyerState] = useState<string | null>(null);
  const buyerState = typedState ?? taxOn.homeState;
  // Cards ticked in the inventory table come in filled in; the ones that can't be sold are named once.
  const [ticked] = useState(() => sellableCards((v.saleCards ?? []) as CardRow[]));
  const [cards, setCards] = useState<SaleCard[]>(ticked.cards);
  const [fromPile, setFromPile] = useState<PileCards | null>(null);
  const [shipping, setShipping] = useState("");
  const [payment, setPayment] = useState<SoldThrough>("paypal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The sale waiting for payment that is open here, if any (#272, part 4).
  const [opened, setOpened] = useState<WaitingSale | null>(null);
  const waitingList = useLoad(loadWaiting);
  const business = useLoad(loadBusiness).data;
  const seller = business?.display_name || NO_NAME;
  const [now] = useState(() => Date.now());

  const [fee, setFee] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const pile = useLoad(async () => (fromPile ? loadLowValueCards() : null), fromPile ? "pile" : "");

  const place = placeOf(payment);
  const tax = taxThrough(payment, taxOn.ruleFor(buyerState));
  const input = { buyerName, buyerState, cards, fromPile, shipping, tax };
  const preview = buildSalePreview(input);
  const namedPiles = pile.data?.piles ?? [];
  const namedPile = namedPiles.find((each) => each.id === fromPile?.pileId) ?? null;
  const soldPile = namedPile ?? pile.data;
  const pileCount = Math.min(parseCards(fromPile?.count ?? "") ?? 0, soldPile?.cards ?? 0);
  const pilePrice = parseDollarsToCents(fromPile?.price ?? "") ?? 0;
  const theirDeal = namedPile?.consignment ?? null;
  const known = soldPile && withCost(soldPile);
  const ourCost = known ? costOf(known, pileCount) : 0;
  // Of what someone else's cards sell for, only our fee is ours.
  const pileCost = theirDeal ? pilePrice - feeCents(theirDeal, pilePrice, pileCount) : ourCost;
  const profit = saleProfit(input, payment, feeText(payment, fee, preview.totalCents), preview.totalCents, pileCost);
  const missing = (step: SaleStep) =>
    preview.missing[step].map((problem) => (
      <div key={problem} role="alert" className="purchase-error">
        {problem}
      </div>
    ));

  const copy = () => {
    const text = invoiceText(input, preview, payment, seller);
    navigator.clipboard.writeText(text).then(
      () => setCopied("Copied. Paste it in the DM."),
      () => setCopied("The browser didn't allow copying. Print or save it instead."),
    );
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(false);
  };

  const changePrice = (index: number, price: string) =>
    setCards(cards.map((each, i) => (i === index ? { ...each, price } : each)));

  const addCard = (card: CardRow) => {
    if (!cards.some((each) => each.cardId === card.id)) setCards([...cards, saleCardOf(card)]);
  };

  const save = () =>
    run(async () => {
      // An opened waiting sale is saved as it is on screen first, so what is booked is what was shown.
      if (opened && !isPlace(payment))
        await markWaitingPaid((await saveWaiting(input, payment, opened)).id, date, profit.feeCents);
      else await postDirectSale(buildDirectSaleRequest(input, payment, date, v.canPost, profit.feeCents));
      v.saveSale(buyerName.trim(), formatCents(preview.totalCents));
    });

  const saveAsWaiting = () =>
    run(async () => {
      if (isPlace(payment)) return; // paid there already
      setOpened(await saveWaiting(input, payment, opened));
      waitingList.reload();
    });

  const openWaiting = (sale: WaitingSale) =>
    run(async () => {
      const found = await Promise.all(sale.cards.map((each) => loadCard(each.card_id)));
      setBuyerName(sale.buyer_name);
      setBuyerState(sale.buyer_state);
      setPayment(sale.payment_method);
      setShipping(sale.shipping_cents ? formatCents(sale.shipping_cents).replace("$", "") : "");
      setCards(
        found.map((card, index) => ({
          ...saleCardOf(card as unknown as CardRow),
          hasPhoto: card.photos.includes("front"),
          price: formatCents(sale.cards[index].price_cents).replace("$", ""),
        })),
      );
      const [low] = sale.from_pile ?? [];
      setFromPile(
        low
          ? {
              count: String(low.count),
              price: formatCents(low.price_cents).replace("$", ""),
              description: low.description,
              pileId: low.pile_id ?? null,
            }
          : null,
      );
      setFee(null);
      setOpened(sale);
    });

  const cancelOpened = () =>
    run(async () => {
      if (!opened) return;
      await cancelWaiting(opened.id);
      setOpened(null);
      setCards([]);
      setFromPile(null);
      setFee(null);
      setBuyerName("");
      waitingList.reload();
    });

  return (
    <Overlay label="Sell to a buyer">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">{mayOnlyLook ? "Unpaid sales" : "Sell to a buyer"}</h2>
          <button className="btn2" onClick={v.closeSale} aria-label="Close">
            ✕
          </button>
        </div>

        {waitingList.data?.length ? (
          <div className="sale-waiting" aria-label="Waiting for payment">
            <span className="lbl">Waiting for payment</span>
            {waitingList.data.map((sale) => (
              <button
                key={sale.id}
                className={opened?.id === sale.id ? "btn" : "btn2"}
                disabled={busy}
                onClick={() => openWaiting(sale)}
              >
                {sale.buyer_name} · {formatCents(sale.total_cents)} · {daysSince(sale.created_at, now)}
                {sale.gone.length ? ` · ${sale.gone.join(", ")} sold elsewhere` : ""}
              </button>
            ))}
          </div>
        ) : null}

        {mayOnlyLook && waitingList.data?.length === 0 ? <p>No sale is waiting for payment.</p> : null}
        {mayOnlyLook && waitingList.error ? (
          <div role="alert" className="purchase-error">
            {waitingList.error}
          </div>
        ) : null}

        <FeesToAdd canPost={v.canPost} />

        {mayOnlyLook && !opened ? null : (
          <>
            <LookOnly when={mayOnlyLook}>
              <Step title="1. Buyer">
                <div className="purchase-grid">
                  <NameBox
                    kind="buyer"
                    label="Buyer *"
                    value={buyerName}
                    onChange={setBuyerName}
                    placeholder="Name or handle"
                  />
                  <label>
                    <span className="lbl">Buyer's state *</span>
                    <input
                      className="in"
                      value={buyerState}
                      onChange={(e) => setBuyerState(e.target.value)}
                      maxLength={2}
                      placeholder="Two letters"
                    />
                  </label>
                </div>
                {missing("buyer")}
              </Step>

              <Step title="2. Cards">
                {ticked.leftOut.length ? (
                  <div role="status" className="sale-invoice-note">
                    Left out, as they can't be sold now (sold, at the grader or lost): {ticked.leftOut.join(", ")}.
                  </div>
                ) : null}
                <CardPicker label="Add a card" picked={cards.map((card) => card.cardId)} onPick={addCard} enterPicks />
                {fromPile ? (
                  <div className="purchase-card-row">
                    {namedPiles.length ? (
                      <select
                        className="in purchase-card-name"
                        aria-label="Which pile"
                        value={fromPile.pileId ?? ""}
                        onChange={(e) => {
                          const picked = namedPiles.find((each) => each.id === Number(e.target.value)) ?? null;
                          setFromPile(fromPileOf(fromPile, fromPile.count, picked));
                        }}
                      >
                        <option value="">Without a pile name</option>
                        {namedPiles.map((each) => (
                          <option key={each.id} value={each.id}>
                            {each.name} ({each.cards.toLocaleString("en-US")} left)
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <input
                      className="in purchase-card-price"
                      value={fromPile.count}
                      onChange={(e) => setFromPile(fromPileOf(fromPile, e.target.value, namedPile))}
                      placeholder="How many"
                      aria-label="How many low-value cards"
                    />
                    <input
                      className="in purchase-card-name"
                      value={fromPile.description}
                      onChange={(e) => setFromPile({ ...fromPile, description: e.target.value })}
                      placeholder="Low-value cards (a name if you like)"
                      aria-label="Name for the low-value cards"
                    />
                    <button className="btn2" aria-label="Remove the low-value cards" onClick={() => setFromPile(null)}>
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className="purchase-card-row">
                    <button className="btn2" onClick={() => setFromPile({ count: "", price: "", description: "" })}>
                      From the low-value pile
                    </button>
                  </div>
                )}
                <LiveOnEbayWarning cardIds={cards.map((card) => card.cardId)} />
                {missing("cards")}
              </Step>

              <Step title="3. Prices and shipping">
                {cards.map((card, index) => (
                  <div key={card.cardId} className="purchase-card-row">
                    {card.hasPhoto ? <FrontPicture cardId={card.cardId} serial={card.serial} /> : null}
                    <span className="purchase-card-name">
                      <span {...cardLink({ id: card.cardId, title: card.description })}>
                        {card.serial} {card.description}
                      </span>
                      {card.costCents !== undefined ? (
                        <span className="lbl"> · cost {formatCents(card.costCents)}</span>
                      ) : null}
                      {card.consignment ? (
                        <small className="sale-owner">{splitNote(card, parseDollarsToCents(card.price))}</small>
                      ) : null}
                    </span>
                    <input
                      className="in purchase-card-price"
                      value={card.price}
                      onChange={(e) => changePrice(index, e.target.value)}
                      placeholder="Price"
                      aria-label={`${card.serial} price`}
                    />
                    <button
                      className="btn2"
                      aria-label={`Remove ${card.serial}`}
                      onClick={() => setCards(cards.filter((each) => each.cardId !== card.cardId))}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {fromPile ? (
                  <label className="purchase-card-row">
                    <span className="purchase-card-name">
                      All the low-value cards together
                      {theirDeal ? (
                        <small className="sale-owner">
                          {splitNote({ consignment: theirDeal, lowest_price_cents: null }, pilePrice, pileCount)}
                        </small>
                      ) : null}
                    </span>
                    <input
                      className="in purchase-card-price"
                      value={fromPile.price}
                      onChange={(e) => setFromPile({ ...fromPile, price: e.target.value })}
                      placeholder="For all"
                      aria-label="Price for all the low-value cards"
                    />
                  </label>
                ) : null}
                <label className="purchase-card-row">
                  <span className="purchase-card-name">Shipping charged</span>
                  <input
                    className="in purchase-card-price"
                    value={shipping}
                    onChange={(e) => setShipping(e.target.value)}
                    placeholder="$0.00"
                  />
                </label>
                {missing("prices")}
              </Step>

              <Step title="4. How they pay">
                <div className="purchase-grid narrow">
                  {placesToSell().length && !opened ? (
                    <label>
                      <span className="lbl">Where it sold *</span>
                      <select
                        className="in"
                        value={place?.channel ?? ""}
                        onChange={(e) => {
                          setPayment((e.target.value || "paypal") as SoldThrough);
                          setFee(null);
                        }}
                      >
                        <option value="">Direct: they pay us</option>
                        {placesToSell().map((each) => (
                          <option key={each.id} value={each.channel}>
                            {each.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {place ? null : (
                    <label>
                      <span className="lbl">Buyer pays with *</span>
                      <select
                        className="in"
                        value={payment}
                        onChange={(e) => {
                          setPayment(e.target.value as SoldThrough);
                          setFee(null);
                        }}
                      >
                        {waysToBePaid().map(([each, label]) => (
                          <option key={each} value={each}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <FeeBox payment={payment} totalCents={preview.totalCents} typed={fee} setTyped={setFee} />
                </div>
                {profit.feeProblem ? (
                  <div role="alert" className="purchase-error">
                    {profit.feeProblem}
                  </div>
                ) : null}
              </Step>
            </LookOnly>
            <Step title="5. Invoice">
              <div className="sale-invoice">
                <BusinessLogo name={business?.logo_name} />
                <div className="sale-invoice-head">
                  <b>{seller}</b>
                  {[business?.address, business?.phone, business?.email].filter(Boolean).map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                  <span>Invoice · {date}</span>
                </div>
                <div className="sale-invoice-note">Bill to: {buyerName.trim() || "—"}</div>
                <table className="purchase-lines">
                  <tbody>
                    {preview.invoice.map((line, index) => (
                      <tr key={index}>
                        <td>{line.label}</td>
                        <td className="amount">{formatCents(line.cents)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td>
                        <b>Total</b>
                      </td>
                      <td className="amount">
                        <b>{formatCents(preview.totalCents)}</b>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="sale-invoice-note">{howToPay(payment)}</div>
              </div>
              <div className="purchase-card-row">
                <button className="btn2" disabled={!preview.canSave} onClick={() => window.print()}>
                  Print or save invoice
                </button>
                <button className="btn2" disabled={!preview.canSave} onClick={copy}>
                  Copy as text
                </button>
                <button
                  className="btn2"
                  hidden={mayOnlyLook || Boolean(place)}
                  disabled={!preview.canSave || busy}
                  onClick={saveAsWaiting}
                >
                  {opened ? "Save the changes, still waiting" : "Save, waiting for payment"}
                </button>
                {copied ? <span role="status">{copied}</span> : null}
              </div>
            </Step>

            {mayOnlyLook ? null : (
              <Step title="6. Paid">
                <label>
                  <span className="lbl">Paid on *</span>
                  <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
              </Step>
            )}
          </>
        )}
        {taxOn.error ? (
          <div role="alert" className="purchase-error">
            {taxOn.error}
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}

        {mayOnlyLook && !opened ? null : (
          <div
            className="sale-totals"
            role="status"
            aria-label={can("see_cost") ? "What the buyer pays and what we keep" : "What the buyer pays"}
          >
            <span>
              Buyer pays <b>{formatCents(preview.totalCents)}</b>
            </span>
            {collectsSalesTax() ? <span>Sales tax in it {formatCents(preview.taxCents)}</span> : null}
            {keepsFee(payment) ? (
              <span>{profit.feeCents === null ? "Fee not entered yet" : `Fee ${formatCents(profit.feeCents)}`}</span>
            ) : null}
            <span hidden={!can("see_cost")}>
              Our profit{keepsFee(payment) && profit.feeCents === null ? " before fees" : ""}{" "}
              <b>{money(profit.profitCents)}</b>
            </span>
          </div>
        )}
        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeSale}>
            Close
          </button>
          {opened && can("refund") ? (
            <button className="btn2" disabled={busy} onClick={cancelOpened}>
              Cancel this sale
            </button>
          ) : null}
          <button
            className="btn"
            hidden={mayOnlyLook}
            disabled={!preview.canSave || busy || Boolean(opened?.gone.length) || profit.feeProblem !== ""}
            onClick={save}
          >
            {busy ? "Saving…" : "Paid: save the sale"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sale-step" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
