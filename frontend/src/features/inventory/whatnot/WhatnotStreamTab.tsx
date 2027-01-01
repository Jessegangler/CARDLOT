// Inventory › Whatnot stream: run a planned show from one screen. The card up now is large, with the next few under it.
// Each mark is saved on the server as it is made, and the page looks for others' marks every few seconds, so a refresh
// or a second person's screen shows the same place. Marks are only notes: "Save results" is what changes the cards.

import { ConnectionNote } from "../../../lib/ConnectionNote";
import { uses } from "../../../lib/features";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { cardLink } from "../cards/cardLink";
import type { ViewProps } from "../../../app/types";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { loadBundleBox, type BundleBox } from "../../settings/businessApi";
import { dayLabel } from "../../performance/dateRange";
import { sportIcon } from "../cards/cardEditLogic";
import { splitNote } from "../consignment/consignmentLogic";
import "../inventory.css";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { PileSale } from "./PileSale";
import "./stream.css";
import {
  countGiveaway,
  loadOpenShows,
  markCard,
  saveOrder,
  saveResults,
  sellFromPile,
  takeBackPileSale,
  type ShowCard,
  type StreamShow,
} from "./whatnotApi";
import {
  MARK_LABELS,
  movedOrder,
  nextStep,
  oldMarks,
  STARTING_BOX,
  storeDraft,
  streamOf,
  type Mark,
} from "./whatnotLogic";

const LOOK_AGAIN_MS = 5000;
const NEXT_SHOWN = 4;

export function WhatnotStreamTab({ v }: ViewProps) {
  const [shows, setShows] = useState<StreamShow[] | null>(null);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  // Counts our own changes, so an answer that was asked for before one doesn't put the old place back.
  const changes = useRef(0);

  const look = useCallback(async () => {
    const asked = changes.current;
    try {
      const open = await loadOpenShows();
      if (asked === changes.current) setShows(open);
      setLoadError("");
    } catch (problem) {
      setLoadError(problem instanceof Error ? problem.message : "Could not load the show.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set once the server answers
    void look();
    const timer = setInterval(() => document.hidden || void look(), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [look, v.cardsAdded]);

  const canSell = can("sell");
  const show = shows?.find(({ id }) => id === pickedId) ?? shows?.[0];
  /** Sends a change and shows the server's answer. */
  const change = async (send: () => Promise<StreamShow>) => {
    changes.current += 1;
    const saved = await send();
    changes.current += 1;
    setShows((all) => (all ?? []).map((each) => (each.id === saved.id ? saved : each)));
  };

  return (
    <>
      <div className="sales-tab-head">
        <h1 className="h2">Whatnot stream</h1>
        <div className="stream-head-buttons">
          {shows && shows.length > 1 ? (
            <select
              className="in"
              aria-label="Show"
              value={show?.id}
              onChange={(e) => setPickedId(Number(e.target.value))}
            >
              {shows.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name} · {dayLabel(each.show_date)}
                </option>
              ))}
            </select>
          ) : null}
          <button className={show ? "btn2" : "btn"} onClick={v.openWhatnot}>
            {canSell ? "Plan a show" : "See the show being planned"}
          </button>
        </div>
      </div>
      <ConnectionNote
        to="whatnot"
        what="Once you are, the viewers and impressions of your shows are on Home and Performance."
      />
      {loadError ? (
        <div role="alert" className="purchase-error">
          {loadError}
        </div>
      ) : null}
      {!shows && !loadError ? <div className="lbl">Loading…</div> : null}
      {shows && !show ? (
        <section className="card">No show is planned. Pick the cards for one, then run the stream from here.</section>
      ) : null}
      {show ? <Stream key={show.id} show={show} change={change} v={v} /> : null}
    </>
  );
}

type Change = (send: () => Promise<StreamShow>) => Promise<void>;

function Stream({ show, change, v }: { show: StreamShow; change: Change } & ViewProps) {
  const { busy, error, run } = useAction();
  const [finishing, setFinishing] = useState(false);
  const stream = streamOf(show);
  const { current, next, marked, last } = stream;
  const canSell = can("sell");
  const box = useLoad(loadBundleBox).data ?? STARTING_BOX;
  const send = (request: () => Promise<StreamShow>) => void run(() => change(request));
  const mark = (row: ShowCard, to: Mark | null, cents: number | null = null, withRow: ShowCard | null = null) =>
    send(() => markCard(show.id, row.card.id, to, cents, withRow?.card.id ?? null));

  // Marks this browser kept before the server did are brought along once.
  const broughtAlong = useRef(false);
  useEffect(() => {
    const old = broughtAlong.current ? [] : oldMarks(show.id);
    broughtAlong.current = true;
    if (!old.length) return;
    void run(
      async () => {
        for (const { cardId, mark: to, soldCents, withCardId } of old) {
          const row = show.cards.find(({ card }) => card.id === cardId);
          if (row && !row.mark) await change(() => markCard(show.id, cardId, to, soldCents, withCardId));
        }
      },
      () => storeDraft(null),
    );
    // Only when the show opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <section className="stream-board" aria-label="So far">
        <div className="stream-show">
          <b>{show.name}</b>
          <span>{dayLabel(show.show_date)}</span>
        </div>
        <Score label="Sold" value={String(stream.soldCount)} />
        <Score label="Sales" value={formatCents(stream.soldCents)} />
        {stream.costCents === null ? null : <Score label="Their cost" value={formatCents(stream.costCents)} />}
        <Score label="Cards left" value={String(next.length + (current ? 1 : 0))} />
      </section>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="stream-stage">
        <div className="stream-main">
          {current ? (
            <UpNow key={current.card.id} row={current} after={next[0] ?? null} busy={busy} mark={mark} />
          ) : (
            <section className="card stream-done">
              <h2 className="h2">{marked.length ? "That was the last card" : "No single cards in this show"}</h2>
              <p>
                {marked.length
                  ? "Check the list below, then save the results."
                  : "Sell from the low-value pile below, then save the results."}
              </p>
            </section>
          )}
          {canSell && uses("low_value") ? (
            <PileSale
              busy={busy}
              sold={marked.length}
              sell={(cards, cents, lot, after) =>
                void run(() => change(() => sellFromPile(show.id, cards, cents, lot)), after)
              }
            />
          ) : null}
          <div className="stream-under" hidden={!canSell}>
            <button className="btn2" disabled={!last || busy} onClick={() => last && mark(last, null)}>
              ↩ Go back{last ? ` to ${last.card.serial}` : ""}
            </button>
            <button className={current ? "btn2" : "btn"} onClick={() => setFinishing(!finishing)}>
              End the stream
            </button>
          </div>
          {finishing ? <Finish show={show} v={v} close={() => setFinishing(false)} /> : null}
        </div>
        <aside className="stream-side">
          {show.giveaway_cards || show.giveaways_given ? (
            <Giveaways show={show} busy={busy} count={(by) => send(() => countGiveaway(show.id, by))} />
          ) : null}
          <section className="card" aria-label="Coming up">
            <div className="lbl">Coming up</div>
            {next.length === 0 ? <div className="stream-note">Nothing after this one.</div> : null}
            <ol className="stream-next">
              {next.slice(0, NEXT_SHOWN).map((row) => (
                <li key={row.card.id}>
                  <span {...linkTo(row.card)}>{row.card.description}</span>
                  <b>{formatCents(row.listed_cents)}</b>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      <RunningOrder
        waiting={current ? [current, ...next] : []}
        marked={marked}
        box={box}
        busy={busy}
        move={(cardId, onto) => send(() => saveOrder(show.id, movedOrder(show, cardId, onto)))}
        takeBack={(row) => (row.pile_cards ? send(() => takeBackPileSale(show.id, row.card.id)) : mark(row, null))}
      />
    </>
  );
}

function Score({ label, value }: { label: string; value: string }) {
  return (
    <div className="stream-score">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

interface UpNowProps {
  row: ShowCard;
  after: ShowCard | null;
  busy: boolean;
  mark: (row: ShowCard, to: Mark, cents?: number, withRow?: ShowCard | null) => void;
}

function UpNow({ row, after, busy, mark }: UpNowProps) {
  const [price, setPrice] = useState("");
  const [pair, setPair] = useState(false);
  const cents = parseDollarsToCents(price);
  const { card } = row;
  const gone = card.status !== "hold" && card.status !== "listed";
  const sell = (event: FormEvent) => {
    event.preventDefault();
    if (cents) mark(row, "sold", cents, pair ? after : null);
  };
  return (
    <form className="card stream-now" onSubmit={sell} aria-label="Up now">
      <div className="stream-now-top">
        <span className="stream-live">Up now</span>
        <span className="stream-ball" aria-hidden="true">
          {card.sport ? sportIcon(card.sport) : "🃏"}
        </span>
      </div>
      <h2 className="stream-title">
        <span {...linkTo(card)}>{card.description}</span>
      </h2>
      <div className="stream-facts">
        <span>{card.serial}</span>
        <span>
          Listed <b>{formatCents(row.listed_cents)}</b>
        </span>
        {card.cost_cents === undefined ? null : (
          <span>
            Cost <b>{formatCents(card.cost_cents)}</b>
          </span>
        )}
        <span>
          Shown before <b>{card.times_shown}×</b>
        </span>
      </div>
      {card.consignment ? <div className="stream-owner">{splitNote(card, cents || row.listed_cents)}</div> : null}
      {gone ? (
        <div role="alert" className="purchase-error">
          This card already left another way. Don&apos;t sell it: skip it.
        </div>
      ) : null}
      {after ? (
        <label className="stream-pair" hidden={!can("sell")}>
          <input type="checkbox" checked={pair} onChange={(e) => setPair(e.target.checked)} />
          <span>2-for-1 with the next card: {after.card.description}</span>
        </label>
      ) : null}
      <div className="stream-buttons" hidden={!can("sell")}>
        <label className="stream-price">
          <span className="lbl">{pair && after ? "Price for both" : "Winning price"}</span>
          <input
            className="in"
            // The next card is ready to type a price for at once.
            autoFocus
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="$0.00"
          />
        </label>
        <button className="btn stream-sold" type="submit" disabled={!cents || busy || gone}>
          Sold
        </button>
        <button className="btn2" type="button" disabled={busy} onClick={() => mark(row, "no_bids")}>
          No bids
        </button>
        <button className="btn2" type="button" disabled={busy} onClick={() => mark(row, "cancelled")}>
          Skip
        </button>
      </div>
    </form>
  );
}

function Giveaways({ show, busy, count }: { show: StreamShow; busy: boolean; count: (by: 1 | -1) => void }) {
  const { giveaway_cards: planned, giveaways_given: given } = show;
  const left = planned - given;
  return (
    <section className="card stream-giveaways" aria-label="Giveaways">
      <div className="lbl">Giveaways</div>
      <div className="stream-left">
        <b>{Math.max(0, left)}</b>
        <span>{left < 0 ? `left, ${-left} over the plan of ${planned}` : `left of ${planned}`}</span>
      </div>
      <div className="stream-under" hidden={!can("sell")}>
        <button className="btn" disabled={busy} onClick={() => count(1)}>
          🎁 Gave one away
        </button>
        <button className="btn2" aria-label="One less given away" disabled={busy || !given} onClick={() => count(-1)}>
          −
        </button>
      </div>
    </section>
  );
}

function Finish({ show, v, close }: { show: StreamShow; close: () => void } & ViewProps) {
  const { busy, error, run } = useAction();
  const hasGiveaways = show.giveaway_cards > 0 || show.giveaways_given > 0;
  // Follows the counter until someone types another number.
  const [typed, setTyped] = useState<string | null>(null);
  const given = typed ?? String(show.giveaways_given);
  const { soldCount, soldCents, current, next } = streamOf(show);
  const left = next.length + (current ? 1 : 0);
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(
      () => saveResults(show, Number(given), v.canPost),
      () => v.inventoryChanged(`Results saved: ${soldCount} sold for ${formatCents(soldCents)}.`),
    );
  };
  return (
    <form className="card stream-finish" onSubmit={save} aria-label="Save results">
      <b>
        {soldCount} sold for {formatCents(soldCents)}
      </b>
      <p>
        Sold cards leave inventory and wait for the Whatnot payout, which books the sales.
        {left
          ? ` ${left} ${left === 1 ? "card" : "cards"} never came up and ${left === 1 ? "stays" : "stay"} as is.`
          : ""}
      </p>
      {hasGiveaways ? (
        <label>
          <span className="lbl">Low-value cards given away</span>
          <input
            className="in"
            inputMode="numeric"
            required
            value={given}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))}
          />
        </label>
      ) : null}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="stream-under">
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save results"}
        </button>
        <button className="btn2" type="button" onClick={close}>
          Not yet
        </button>
      </div>
    </form>
  );
}

const linkTo = ({ id, description, sport }: ShowCard["card"]) => cardLink({ id, title: description, sport });

interface RunningOrderProps {
  waiting: ShowCard[];
  marked: ShowCard[];
  box: BundleBox;
  busy: boolean;
  move: (cardId: number, onto: number) => void;
  takeBack: (row: ShowCard) => void;
}

function RunningOrder({ waiting, marked, box, busy, move, takeBack }: RunningOrderProps) {
  const [dragged, setDragged] = useState<number | null>(null);
  return (
    <section className="card" aria-label="Running order">
      <div className="lbl">{can("sell") ? "Running order: drag to change it" : "Running order"}</div>
      <ol className="stream-order">
        {waiting.map((row, index) => {
          const { id, serial, description } = row.card;
          return (
            <li
              key={id}
              className={dragged === id ? "stream-row dragged" : "stream-row"}
              draggable={can("sell")}
              onDragStart={() => setDragged(id)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(event) => dragged && event.preventDefault()}
              onDrop={() => dragged && dragged !== id && move(dragged, id)}
            >
              <span className="stream-place">{index === 0 ? "Now" : index + 1}</span>
              <span className="stream-row-name">
                <span {...linkTo(row.card)}>{description}</span> <span className="stream-note">{serial}</span>
              </span>
              <span>{formatCents(row.listed_cents)}</span>
              <span className="stream-row-buttons" hidden={!can("sell")}>
                <button
                  className="btn2"
                  aria-label={`Move ${serial} up`}
                  disabled={busy || index === 0}
                  onClick={() => move(id, waiting[index - 1].card.id)}
                >
                  ↑
                </button>
                <button
                  className="btn2"
                  aria-label={`Move ${serial} down`}
                  disabled={busy || index === waiting.length - 1}
                  onClick={() => move(id, waiting[index + 1].card.id)}
                >
                  ↓
                </button>
                <button
                  className="btn2"
                  aria-label={`Show ${serial} now`}
                  disabled={busy || index === 0}
                  onClick={() => move(id, waiting[0].card.id)}
                >
                  Show now
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {marked.length ? <div className="lbl stream-shown">Already shown</div> : null}
      <ol className="stream-order">
        {marked.map((row) => (
          <li key={row.card.id} className="stream-row">
            <span className={`stream-mark stream-mark-${row.mark}`}>{row.mark ? MARK_LABELS[row.mark] : ""}</span>
            <span className="stream-row-name">
              <span {...linkTo(row.card)}>{row.card.description}</span>{" "}
              <span className="stream-note">
                {[row.card.serial, row.mark_bundle ? "2-for-1" : "", nextStep(row.mark, row.card.times_shown, box)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span>{row.mark_cents === null ? "" : formatCents(row.mark_cents)}</span>
            <button
              className="btn2"
              hidden={!can(row.pile_cards ? "refund" : "sell")}
              aria-label={`${row.pile_cards ? "Take back" : "Change"} ${row.card.serial}`}
              disabled={busy}
              onClick={() => takeBack(row)}
            >
              {row.pile_cards ? "Take back" : "Change"}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
