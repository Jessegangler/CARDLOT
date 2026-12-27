// Changing a sale, a buy or a trade that was entered: the same boxes, filled in, on a screen of their own. The old
// one stays until the correct one is saved in its place, so nothing is lost by closing this.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { Overlay } from "../../lib/Overlay";
import { LookOnly } from "../../lib/LookOnly";
import { useEscapeToClose } from "../../lib/useEscape";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadLowValueCards } from "../inventory/lowValue/lowValueApi";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import {
  buyToSend,
  checkBuy,
  draftOfBuy,
  spelledBefore,
  vendorName,
  type BuyDraft,
} from "../inventory/showMode/buyLogic";
import { BuyPanel } from "../inventory/showMode/BuyPanel";
import {
  checkSale,
  draftOf,
  pileCard,
  saleCard,
  toSend,
  typedPrice,
  type Draft,
  type SaleCard,
} from "../inventory/showMode/saleLogic";
import { SellPanel } from "../inventory/showMode/SellPanel";
import { changeBuy, changeSale, changeTrade, findCard } from "../inventory/showMode/showModeApi";
import {
  cashInBox,
  newClientId,
  type OpenShow,
  type ShowBuy,
  type ShowSale,
} from "../inventory/showMode/showModeLogic";
import { tradedCards } from "../inventory/trade/tradeApi";
import type { TradeInput } from "../inventory/trade/tradeLogic";
import { TradeModal } from "../inventory/trade/TradeModal";
import type { Update } from "./CardShowPage";

interface ChangeProps<Entry> extends ViewProps {
  show: OpenShow;
  entry: Entry;
  hideCosts: boolean;
  update: Update;
  close: () => void;
}

export function ChangeEntry(props: ChangeProps<ShowSale | ShowBuy>) {
  const { entry } = props;
  if ("lines" in entry) return <ChangeSale {...props} entry={entry} />;
  return entry.cards_out.length ? <ChangeTrade {...props} entry={entry} /> : <ChangeBuy {...props} entry={entry} />;
}

interface WindowProps {
  title: string;
  /** Someone who may only look sees what was entered, with every box off. */
  mayChange: boolean;
  close: () => void;
  children: React.ReactNode;
}

function ChangeWindow({ title, mayChange, close, children }: WindowProps) {
  useEscapeToClose(close);
  return (
    <Overlay label={title}>
      <div className="card purchase-card show-mode">
        <div className="purchase-head">
          <h2 className="h2">{title}</h2>
          <button className="btn2" onClick={close} aria-label="Close">
            ✕
          </button>
        </div>
        {mayChange ? null : <p>Your role can look at this, but not change it.</p>}
        <LookOnly when={!mayChange}>{children}</LookOnly>
      </div>
    </Overlay>
  );
}

const overOrShort = (cents: number) =>
  cents === 0 ? "right" : `${formatCents(Math.abs(cents))} ${cents > 0 ? "over" : "short"}`;

/** After the count, a change in cash also changes what was over or short. `newCash` is what goes in the box now. */
function CountNote({ show, entry, newCash }: { show: OpenShow; entry: ShowSale | ShowBuy; newCash: number }) {
  const { counted_cash_cents: counted, expected_cash_cents: expected } = show;
  // Not counted yet, or not for this person to see (#582).
  if (counted === null || counted === undefined || expected === undefined) return null;
  const before = counted - expected;
  const after = before + cashInBox(entry) - newCash;
  if (after === before) return null;
  return (
    <div role="status">
      The cash count was {overOrShort(before)}. With this change it is {overOrShort(after)}.
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return text ? (
    <div role="alert" className="purchase-error">
      {text}
    </div>
  ) : null;
}

function ChangeSale(props: ChangeProps<ShowSale>) {
  const { entry, close } = props;
  const cards = useLoad(async () => {
    const pile = entry.lines.some((line) => !line.serial) ? await loadLowValueCards() : { cards: 0, cost_cents: 0 };
    const named = "piles" in pile ? (pile.piles ?? []) : [];
    return Promise.all(
      entry.lines.map(async (line) => {
        if (line.serial) return { ...saleCard(await findCard(line.serial), line.paid_cents), listed: line.was_listed };
        const from = named.find((each) => each.id === line.pile_id) ?? null;
        return pileCard(from ?? pile, line.count, line.description, line.paid_cents, from);
      }),
    );
  });
  return (
    <ChangeWindow title="Change the sale" mayChange={can("sell")} close={close}>
      <Problem text={cards.error} />
      {cards.data ? (
        <SaleBoxes {...props} cards={cards.data} />
      ) : cards.error ? null : (
        <div className="lbl">Loading…</div>
      )}
    </ChangeWindow>
  );
}

function SaleBoxes({ show, entry, hideCosts, update, close, cards }: ChangeProps<ShowSale> & { cards: SaleCard[] }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(entry, cards, show.tax));
  const { busy, error, run } = useAction();
  const { buyerPaysCents, problem } = checkSale(draft, show.tax);
  return (
    <>
      <SellPanel
        draft={draft}
        setDraft={(change) => setDraft((now) => ({ ...now, ...change }))}
        tax={show.tax}
        hideCosts={hideCosts}
        onSell={() =>
          void run(() => update(() => changeSale(show.id, entry.client_id, toSend(draft, show.tax))), close)
        }
        changing
        busy={busy}
      />
      {problem ? null : (
        <CountNote show={show} entry={entry} newCash={draft.payment === "show_cash" ? buyerPaysCents : 0} />
      )}
      <Problem text={error} />
    </>
  );
}

function ChangeBuy({ show, entry, update, close }: ChangeProps<ShowBuy>) {
  const [draft, setDraft] = useState<BuyDraft>(() => draftOfBuy(entry));
  const { busy, error, run } = useAction();
  const { totalCents, problem } = checkBuy(draft);
  const save = async () => {
    await update(() => changeBuy(show.id, entry.client_id, buyToSend(draft, show)));
  };
  return (
    <ChangeWindow title="Change the buy" mayChange={can("buy")} close={close}>
      <BuyPanel
        draft={draft}
        setDraft={(change) => setDraft((now) => ({ ...now, ...change }))}
        busy={busy}
        suggestedLot={entry.lot}
        onBook={() => void run(save, close)}
        changing
      />
      {problem ? null : (
        <CountNote show={show} entry={entry} newCash={draft.payment === "show_cash" ? -totalCents : 0} />
      )}
      <Problem text={error} />
    </ChangeWindow>
  );
}

function ChangeTrade({ v, show, entry, hideCosts, update, close }: ChangeProps<ShowBuy>) {
  const [clientId] = useState(newClientId);
  const cards = useLoad(() => Promise.all(entry.cards_out.map((card) => findCard(card.serial))));
  if (!cards.data) {
    return (
      <ChangeWindow title="Change the trade" mayChange={can("buy")} close={close}>
        {cards.error ? <Problem text={cards.error} /> : <div className="lbl">Loading…</div>}
      </ChangeWindow>
    );
  }
  const cash = entry.received_cents || entry.price_cents;
  const trade: TradeInput = {
    cardsOut: cards.data.map((card, index) => ({ card, credit: typedPrice(entry.cards_out[index].credit_cents) })),
    cardsIn: entry.cards.map((card) => ({ description: card.description, price: typedPrice(card.price_cents) })),
    direction: entry.received_cents ? "they_pay" : entry.price_cents ? "we_pay" : "none",
    cash: cash ? typedPrice(cash) : "",
    cashMethod: "show_cash",
    toReseller: false,
  };
  const save = async (typed: string, changed: TradeInput) => {
    const from = { vendor: spelledBefore(show, typed), lot: entry.lot };
    const body = { client_id: clientId, ...from, ...tradedCards(changed) };
    await update(() => changeTrade(show.id, entry.client_id, body));
    close();
  };
  return (
    <TradeModal
      v={v}
      atShow={{
        name: show.name,
        tax: show.tax,
        hideCosts,
        close,
        save,
        start: { vendor: vendorName(entry), trade },
        changing: {
          note: (cashNow) => <CountNote show={show} entry={entry} newCash={-cashNow} />,
        },
      }}
    />
  );
}
