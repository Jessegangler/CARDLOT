// Low-value cards: thousands of cards kept as one count and one total cost, never listed one by one. They leave by
// count, into a binder to sell or as a giveaway, or one at a time when a card is worth logging. The rules live in the server's services/low_value_cards.py.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { loadLots, type Lot } from "../../performance/performanceApi";
import { formatCents } from "../purchase/purchaseLogic";
import "../inventory.css";
import { AddCardsForm } from "./AddCardsForm";
import { CountForm } from "./CountForm";
import { LotCostForm } from "./LotCostForm";
import { SlowStock, SoldPrices } from "./PileFacts";
import { NamePileForm, PilePicker } from "./NamedPiles";
import { PullCardModal } from "./PullCardModal";
import { BinderForm, GiveawayForm, LostForm } from "./TakeOutForms";
import "./lowValue.css";
import { loadLowValueCards, undoMove, type LowValueCards, type LowValueMove } from "./lowValueApi";
import { averageCost, canUndoMove, describeMove, signedCards, withCost, withLowValue } from "./lowValueLogic";

type OpenForm = "add" | "binder" | "giveaway" | "pull" | "lot" | "lost" | "count" | null;

export function LowValueTab({ v }: ViewProps) {
  /** The pile that is open. Null is the one without a name. */
  const [pileId, setPileId] = useState<number | null>(null);
  const loaded = useLoad(() => loadLowValueCards(pileId), String(pileId));
  // After a switch the earlier pile is still here for a moment. Nobody may take cards out of the wrong one.
  const pool = (loaded.data?.pile_id ?? null) === pileId ? loaded.data : null;
  const [naming, setNaming] = useState<"new" | "change" | null>(null);
  const piles = loaded.data?.piles ?? [];
  const pile = piles.find((each) => each.id === pileId) ?? null;
  const loadedLots = useLoad(async () => (can("see_cost") ? loadLots() : []));
  const lots = loadedLots.data ?? [];
  const owner = pile?.consignment?.name ?? "";
  const [form, setForm] = useState<OpenForm>(null);
  const [changing, setChanging] = useState<LowValueMove | null>(null);
  const saved = (message: string) => {
    setForm(null);
    setChanging(null);
    setNaming(null);
    loaded.reload();
    loadedLots.reload();
    v.inventoryChanged(message);
  };
  const openPile = (id: number | null) => {
    setPileId(id);
    setForm(null);
    setChanging(null);
    setNaming(null);
  };
  return (
    <>
      <h1 className="h2">Low-value cards</h1>
      <div className="low-value-intro">
        Cards not worth listing one by one. Only their count and total cost are kept, so they stay out of figures such
        as sell-through.
      </div>
      {loaded.data ? <PilePicker piles={piles} open={pileId} onOpen={openPile} onNew={() => setNaming("new")} /> : null}
      {naming ? (
        <NamePileForm
          key={naming}
          pile={naming === "change" ? pile : null}
          onClose={() => setNaming(null)}
          onSaved={(made, message) => {
            saved(message);
            setPileId(made.id);
          }}
        />
      ) : null}
      {pile && pool ? (
        <div className="low-value-head">
          <h2 className="h2">{pile.name}</h2>
          <button className="btn2" hidden={!can("buy")} onClick={() => setNaming("change")}>
            Change name or price
          </button>
        </div>
      ) : null}
      {loaded.error ? (
        <div role="alert" className="purchase-error">
          {loaded.error}
        </div>
      ) : null}
      {loaded.loading && !pool ? <div className="lbl">Loading…</div> : null}
      {pool ? (
        <>
          {owner ? (
            <div className="low-value-intro">
              These belong to {owner}, so they have no cost and don&apos;t count as our stock. Sell them with “Sell to a
              buyer”. Give some back, or say that some are lost, under Inventory › Consignment.
            </div>
          ) : null}
          <PoolFigures pool={pool} askingCents={pile?.asking_price_cents ?? null} isOurs={!owner} />
          <SlowStock pool={pool} />
          {pool.moves.length === 0 && form === null ? <FirstSteps /> : null}
          <div className="low-value-buttons">
            <button
              className="btn2"
              hidden={Boolean(owner) || !can("edit_cards")}
              onClick={() => setForm("pull")}
              disabled={pool.cards === 0}
            >
              Pull a card out
            </button>
            <button
              className="btn2"
              hidden={Boolean(owner) || !can("edit_cards")}
              onClick={() => setForm("binder")}
              disabled={pool.cards === 0}
            >
              Make a binder to sell
            </button>
            <button
              className="btn2"
              hidden={Boolean(owner) || !can("bulk_change")}
              onClick={() => setForm("giveaway")}
              disabled={pool.cards === 0}
            >
              Give some away
            </button>
            <button
              className="btn2"
              hidden={Boolean(owner) || !can("bulk_change")}
              onClick={() => setForm("lost")}
              disabled={pool.cards === 0}
            >
              Lost or thrown away
            </button>
            <button
              className="btn2"
              hidden={!can("bulk_change")}
              onClick={() => setForm("count")}
              disabled={pool.moves.length === 0}
            >
              I counted the pile
            </button>
            <button
              className={pool.cards === 0 ? "btn" : "btn2"}
              hidden={!can(owner ? "edit_cards" : "buy")}
              onClick={() => setForm("add")}
            >
              Add cards
            </button>
          </div>
          {form === "add" ? (
            <AddCardsForm
              owner={owner}
              pool={pool}
              lots={lots.map((lot) => lot.lot)}
              canPost={v.canPost}
              onSaved={saved}
              onClose={() => setForm(null)}
            />
          ) : null}
          {form === "binder" ? (
            <BinderForm pool={pool} lots={lots} onSaved={saved} onClose={() => setForm(null)} />
          ) : null}
          {form === "pull" ? (
            <PullCardModal pool={pool} lots={lots} canPost={v.canPost} onSaved={saved} onClose={() => setForm(null)} />
          ) : null}
          {form === "count" ? (
            <CountForm
              pileId={pool.pile_id}
              owner={owner}
              canPost={v.canPost}
              onSaved={saved}
              onClose={() => setForm(null)}
            />
          ) : null}
          {form === "lost" ? (
            <LostForm pool={pool} canPost={v.canPost} onSaved={saved} onClose={() => setForm(null)} />
          ) : null}
          {form === "lot" ? <LotCostForm lots={lots} onSaved={saved} onClose={() => setForm(null)} /> : null}
          {pile || !can("see_cost") ? null : <LotShares pool={pool} lots={lots} onMark={() => setForm("lot")} />}
          {form === "giveaway" ? (
            <GiveawayForm pool={pool} canPost={v.canPost} onSaved={saved} onClose={() => setForm(null)} />
          ) : null}
          <SoldPrices pool={pool} />
          {changing ? (
            <AddCardsForm
              owner={owner}
              key={changing.id}
              pool={pool}
              added={changing}
              lots={lots.map((lot) => lot.lot)}
              canPost={v.canPost}
              onSaved={saved}
              onClose={() => setChanging(null)}
            />
          ) : null}
          <History
            moves={pool.moves}
            onChange={setChanging}
            onUndone={() => saved("Undone. The cards and their cost are back.")}
          />
        </>
      ) : null}
    </>
  );
}

/** Shown until the first cards are in: what to have ready, and what happens after Save. */
function FirstSteps() {
  return (
    <section className="card">
      <div className="lbl">Nothing here yet. Start with “Add cards”</div>
      <ol className="low-value-steps">
        <li>Have two numbers ready: how many low-value cards you have, and what they cost in total.</li>
        <li>Say whether that cost is in the books already, for example from Xero, so it is not counted twice.</li>
        <li>
          Save. A rough count is fine: every number has a Change button. After that, take cards out by count: into a
          binder to sell, or as a giveaway.
        </li>
      </ol>
    </section>
  );
}

interface PoolFiguresProps {
  pool: LowValueCards;
  askingCents: number | null;
  isOurs: boolean;
}

function PoolFigures({ pool, askingCents, isOurs }: PoolFiguresProps) {
  const known = isOurs ? withCost(pool) : null;
  const figures = [
    { label: "Cards left", value: pool.cards.toLocaleString("en-US") },
    ...(known
      ? [
          { label: "Their total cost", value: formatCents(known.cost_cents) },
          { label: "Average cost per card", value: averageCost(known) },
        ]
      : []),
    ...(askingCents === null ? [] : [{ label: "Asking price per card", value: formatCents(askingCents) }]),
  ];
  return (
    <div className="low-value-figures">
      {figures.map((figure) => (
        <div key={figure.label} className="card">
          <div className="lbl">{figure.label}</div>
          <div className="low-value-figure">{figure.value}</div>
        </div>
      ))}
    </div>
  );
}

/** Which lots the pile's cost came from. Marking one changes what the lot cost, never the pile. */
function LotShares({ pool, lots, onMark }: { pool: LowValueCards; lots: Lot[]; onMark: () => void }) {
  if (pool.moves.length === 0) return null;
  return (
    <section className="card">
      <div className="low-value-head">
        <div className="lbl">Which lots they came from</div>
        <button className="btn2" hidden={!can("buy")} onClick={onMark} disabled={lots.length === 0}>
          Say what a lot cost
        </button>
      </div>
      <div className="low-value-intro">
        What was paid for them, so each lot costs what you really paid. Cards given away, lost or sold by count stay in
        it.
      </div>
      <table className="purchase-lines">
        <tbody>
          {withLowValue(lots).map((lot) => (
            <tr key={lot.lot}>
              <td>{lot.lot}</td>
              <td className="amount">
                {lot.low_value_cards === null ? "" : `${lot.low_value_cards.toLocaleString("en-US")} cards`}
              </td>
              <td className="amount">{formatCents(lot.low_value_cost_cents)}</td>
            </tr>
          ))}
          <tr>
            <td>No known lot</td>
            <td />
            <td className="amount">{formatCents(pool.no_lot_cents ?? 0)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

interface HistoryProps {
  moves: LowValueMove[];
  onChange: (move: LowValueMove) => void;
  onUndone: () => void;
}

function History({ moves, onChange, onUndone }: HistoryProps) {
  const [asking, setAsking] = useState<number | null>(null);
  const { busy, error, run } = useAction();
  if (moves.length === 0) return null;
  return (
    <section className="card">
      <div className="lbl">History</div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="wide-table low-value-history">
        <table className="purchase-lines">
          <tbody>
            {moves.map((move) => (
              <tr key={move.id}>
                <td className="memo">{move.move_date}</td>
                <td className="low-value-move">
                  {describeMove(move)}
                  {move.entry_status === "draft" ? (
                    <span className="chip low-value-draft">Draft for the approver</span>
                  ) : null}
                </td>
                <td className="amount">{signedCards(move.cards)}</td>
                {move.cost_cents === undefined ? null : (
                  <td className="amount">{formatCents(Math.abs(move.cost_cents))}</td>
                )}
                <td className="amount">
                  {!canUndoMove(move) ? null : asking === move.id ? (
                    <>
                      <button className="btn" disabled={busy} onClick={() => run(() => undoMove(move.id), onUndone)}>
                        Yes, undo
                      </button>{" "}
                      <button className="btn2" onClick={() => setAsking(null)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <>
                      {move.kind === "added" ? (
                        <button
                          hidden={!can("buy")}
                          className="btn2"
                          aria-label={`Change ${describeMove(move)}`}
                          onClick={() => onChange(move)}
                        >
                          Change
                        </button>
                      ) : null}{" "}
                      <button
                        hidden={!can("bulk_change")}
                        className="btn2"
                        aria-label={`Undo ${describeMove(move)}`}
                        onClick={() => setAsking(move.id)}
                      >
                        Undo
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
