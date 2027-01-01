// Sabo's selling assistant: her button at the bottom of the inventory menu, and the box it opens. Pick cards (she
// starts with the ones on Hold assigned to eBay), have her check them against our own sales (#265), and list the good ones.
// RULE: Sabo recommends, a partner decides. Nothing goes on eBay without a click on that card.

import { useCallback, useRef, useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { Overlay } from "../../../lib/Overlay";
import { useEscape } from "../../../lib/useEscape";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import "../../sabo/sabo.css";
import "../inventory.css";
import { CardFilterPanel } from "../cards/CardFilterPanel";
import { loadCards, loadFilterChoices, type CardRow } from "../cards/cardsApi";
import { EbaySetup } from "./EbaySetup";
import { ListMany } from "./ListMany";
import { SeveralForm } from "./SeveralForm";
import { SellerCard } from "./SellerCard";
import { checkPrices, loadEbayStatus, loadListingChoices, type CheckResults, type PriceCheck } from "./saboSellerApi";
import { BATCH_SIZE, EBAY_CARDS, bestFirst, sourceNotes, withEbay } from "./saboSellerLogic";
import "./saboSeller.css";

export function SaboSellerButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="saboSeller-button" onClick={() => setOpen(true)}>
        <span className="sbAv sbAvL" />
        <span>
          <b>Sabo</b> <br />
          eBay seller assistant
        </span>
      </button>
      {open ? <SaboSeller onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * Opens over the page with `onClose`, as from the inventory menu, or as part of the page without it. With `only`, it
 * opens on just those cards ("Sell on eBay" on a card's page or on ticked rows, #228) and checks them at once.
 * `useListedPrice` starts each price box with the listed price just typed for the card ("Save and resell").
 */
interface SaboSellerProps {
  onClose?: () => void;
  only?: CardRow[];
  useListedPrice?: boolean;
}

export function SaboSeller({ onClose, only, useListedPrice = false }: SaboSellerProps) {
  useEscape(onClose !== undefined, () => onClose?.());
  const [filters, setFilters] = useState(EBAY_CARDS);
  const [showFilters, setShowFilters] = useState(true);
  const [search, setSearch] = useState("");
  const [batches, setBatches] = useState(1);
  const [results, setResults] = useState<CheckResults | null>(null);
  const [ticked, setTicked] = useState<number[]>([]);
  const [together, setTogether] = useState(false);
  const listers = useRef(new Map<number, () => Promise<string>>());
  const { busy, error, run } = useAction();

  const status = useLoad(loadEbayStatus);
  const choices = useLoad(loadFilterChoices);
  const isReady = Boolean(status.data?.ready_to_list);
  const policies = useLoad(async () => (isReady ? await loadListingChoices() : null), String(isReady));
  const query = {
    statuses: ["hold" as const],
    search,
    filters,
    sort: { key: "cost_cents" as const, ascending: false },
    limit: batches * BATCH_SIZE,
  };
  const onlyIds = only?.map((card) => card.id) ?? [];
  const cards = useLoad(
    () => (only ? Promise.resolve({ items: only, total: only.length }) : loadCards(query)),
    only ? `only ${onlyIds.join(",")}` : JSON.stringify(query),
  );
  // Opened on chosen cards: they are checked straight away, so the next click can be the listing.
  const firstCheck = useLoad(
    () => (onlyIds.length ? checkPrices(onlyIds) : Promise.resolve(null)),
    `first ${onlyIds.join(",")}`,
  );
  const total = cards.data?.total ?? 0;
  const batch = (cards.data?.items ?? []).slice((batches - 1) * BATCH_SIZE);
  const shownResults = results ?? firstCheck.data;
  const checks = new Map<number, PriceCheck>(shownResults?.checks.map((check) => [check.card_id, check]));

  const pickOthers = (change: () => void) => {
    change();
    setBatches(1);
    setResults(null);
    setTicked([]);
  };
  const checkBatch = () => run(async () => setResults(await checkPrices(batch.map((card) => card.id))));
  const recheck = useCallback(
    (cardId: number) =>
      run(async () => {
        const [fresh] = (await checkPrices([cardId])).checks;
        setResults((current) => {
          const before = current ?? firstCheck.data;
          return (
            before && {
              ...before,
              checks: before.checks.map((check) => (check.card_id === cardId ? fresh : check)),
            }
          );
        });
      }),
    [run, firstCheck.data],
  );

  const sellCount = shownResults?.checks.filter((check) => check.sell).length ?? 0;
  // Without a sale of our own to go by, Sabo can't say whether a card is worth selling (#265).
  const knownCount = shownResults?.checks.filter((check) => check.basis !== "none").length ?? 0;
  const verdict = knownCount
    ? `${sellCount || "None"} ${sellCount === 1 ? "is" : "are"} worth selling now.`
    : "I have no sale of ours to go by, so the price is up to you.";
  const greeting = shownResults
    ? `I looked at ${shownResults.checks.length} card${shownResults.checks.length === 1 ? "" : "s"}. ${verdict}`
    : only
      ? "Looking at your card now…"
      : "Howdy! Pick your cards and I'll check what we sold the same ones for.";

  const body = (
    <>
      <div className="purchase-head">
        <div className="saboSeller-hello">
          <span className="sbAv sbAvL" />
          <div>
            <h2 className="h2">Sabo&apos;s eBay seller assistant</h2>
            <div>{greeting}</div>
          </div>
        </div>
        {onClose ? (
          <button className="btn2" onClick={onClose} aria-label="Close">
            ✕
          </button>
        ) : null}
      </div>

      {status.data ? <EbaySetup status={status.data} /> : null}

      {only ? null : (
        <div className="saboSeller-pick">
          <input
            className="in"
            aria-label="Search cards"
            placeholder="Title, player, set, lot or serial #"
            value={search}
            onChange={(e) => pickOthers(() => setSearch(e.target.value))}
          />
          <button className="btn2" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
            Filters {showFilters ? "▴" : "▾"}
          </button>
          <button className="btn" disabled={busy || cards.loading || batch.length === 0} onClick={checkBatch}>
            {busy ? "Checking…" : `Check ${batch.length === 1 ? "this card" : `these ${batch.length} cards`}`}
          </button>
        </div>
      )}
      {showFilters && !only ? (
        <CardFilterPanel
          filters={filters}
          choices={withEbay(choices.data)}
          change={(changed) => pickOthers(() => setFilters(changed))}
        />
      ) : null}

      {[error, cards.error, status.error, firstCheck.error].filter(Boolean).map((problem) => (
        <div key={problem} role="alert" className="purchase-error">
          {problem}
        </div>
      ))}
      {shownResults
        ? sourceNotes(shownResults).map((note) => (
            <div key={note} className="purchase-warning">
              {note}
            </div>
          ))
        : null}

      {!cards.loading && total === 0 && !cards.error ? (
        <p>
          No cards on Hold match. Set a card&apos;s &quot;Assigned to&quot; to eBay in its details, or change the
          filters here.
        </p>
      ) : null}
      {can("list_on_ebay") && batch.length > 1 ? (
        together ? (
          <SeveralForm
            cards={batch}
            notReady={isReady ? "" : "Connect eBay first."}
            onClose={() => {
              setTogether(false);
              cards.reload();
            }}
          />
        ) : (
          <button className="btn2" onClick={() => setTogether(true)}>
            Sell several cards in one listing
          </button>
        )
      ) : null}
      <ul className="saboSeller-cards">
        {bestFirst(batch, checks).map((card) => (
          <SellerCard
            key={card.id}
            card={card}
            check={checks.get(card.id)}
            status={status.data}
            choices={policies.data}
            startPriceCents={useListedPrice ? card.listed_price_cents : null}
            recheck={() => recheck(card.id)}
            many={{
              ticked: ticked.includes(card.id),
              tick: (on) => setTicked((ids) => [...ids.filter((id) => id !== card.id), ...(on ? [card.id] : [])]),
              listers,
            }}
          />
        ))}
      </ul>
      {can("list_on_ebay") ? (
        <ListMany
          ticked={batch.filter((card) => ticked.includes(card.id))}
          listers={listers}
          onDone={() => setTicked([])}
        />
      ) : null}
      {total > batches * BATCH_SIZE ? (
        <button
          className="btn2"
          disabled={busy}
          onClick={() => {
            setBatches(batches + 1);
            setResults(null);
            setTicked([]);
          }}
        >
          Next {Math.min(BATCH_SIZE, total - batches * BATCH_SIZE)} of {total} cards
        </button>
      ) : null}
    </>
  );
  if (!onClose) return <section className="card saboSeller-page">{body}</section>;
  return (
    <Overlay label="Sabo's eBay seller assistant">
      <div className="card purchase-card saboSeller">{body}</div>
    </Overlay>
  );
}
