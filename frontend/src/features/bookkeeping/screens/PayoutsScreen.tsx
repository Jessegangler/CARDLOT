/** Payouts (B2): the app fills each payout in from its file; Jesse picks any card it could not match, then approves. */

import { useState } from "react";
import { getJson } from "../../../lib/apiClient";
import { ConnectionNote, FileNote } from "../../../lib/ConnectionNote";
import { uses } from "../../../lib/features";
import { serverTime } from "../../../lib/serverTime";
import { loadLowValueCards } from "../../inventory/lowValue/lowValueApi";
import { loadEbayHealth } from "../../sabo/ebayHealthApi";
import { booksApi, type Card as CardRow, type FetchedPayouts, type PayoutLine } from "../api";
import { money, shortDate } from "../format";
import { focusedId, type ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState, StatusPill } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { pickedSerials } from "./pickedSerials";

export function PayoutsScreen({ isApprover, focus, go }: ScreenProps) {
  const payouts = useLoad(() => booksApi.payouts());
  const list = payouts.data ?? [];
  const openId = focusedId(focus) ?? (list.find((payout) => payout.status === "draft") ?? list[0])?.id;

  const health = useLoad(loadEbayHealth);
  // With eBay turned off (#492) it is still asked while connected, because its sales keep coming in.
  const usesEbay = uses("ebay") || Boolean(health.data?.connected);
  const fetching = useAction();
  const [fetched, setFetched] = useState<FetchedPayouts | null>(null);
  const fromEbay = () =>
    void fetching.run(async () => {
      setFetched(null);
      setFetched(await booksApi.payoutsFromEbay());
      payouts.reload();
    });

  return (
    <div className="bkGrid bkPayouts">
      <div className="bkNotes">
        <ConnectionNote
          to="ebay"
          what="Once you are, payouts come in by themselves. Until then, drop eBay's payout file."
        />
        <FileNote from="whatnot" />
      </div>
      <Card title="All payouts">
        {usesEbay ? (
          <>
            <div className="bkRow" style={{ margin: "6px 0" }}>
              {health.data?.connected ? (
                <button className="btn2" disabled={fetching.busy} onClick={fromEbay}>
                  {fetching.busy ? "Asking eBay…" : "Get payouts from eBay"}
                </button>
              ) : null}
              <span>
                {health.data?.connected ? "Or bring in" : "Bring in"} the payout file: on eBay, Seller Hub › Payments ›
                Reports.
              </span>
            </div>
            {health.data?.payouts_checked_at ? (
              <div className="bkMuted">
                CARDLOT looks by itself about once an hour. eBay last answered{" "}
                {serverTime(health.data.payouts_checked_at).toLocaleString("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                .
              </div>
            ) : null}
          </>
        ) : null}
        <button className="acctLink" onClick={() => go("reconcile")}>
          Drop payout files in Reconcile
        </button>
        <ErrorNote text={fetching.error} />
        {fetched ? (
          <div role="status">
            {fetched.payouts.length
              ? `Brought in ${fetched.payouts.length} from eBay.`
              : "Nothing new to bring in from eBay."}
          </div>
        ) : null}
        {fetched?.problems.map((problem) => (
          <div key={problem} className="acctWarn" style={{ margin: "4px 0" }}>
            {problem}
          </div>
        ))}
        <LoadState
          loading={payouts.loading}
          error={payouts.error}
          empty={payouts.data?.length === 0}
          emptyText="No payouts yet."
        >
          <div className="wide-table">
            <table className="bkTable bkStack">
              <tbody>
                {(payouts.data ?? []).map((payout) => (
                  <tr
                    key={payout.id}
                    onClick={() => go("payouts", payout.id)}
                    style={{ cursor: "pointer", background: payout.id === openId ? "var(--sel)" : undefined }}
                  >
                    <td>{payout.payout_ref}</td>
                    <td>{shortDate(payout.deposit_date)}</td>
                    <td>
                      <StatusPill status={payout.needs_review ? "needs review" : payout.status} />
                    </td>
                    <td className="num">{money(payout.net_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LoadState>
      </Card>
      {openId === undefined ? null : (
        <PayoutCard key={openId} payoutId={openId} isApprover={isApprover} onChanged={payouts.reload} />
      )}
    </div>
  );
}

function PayoutCard({
  payoutId,
  isApprover,
  onChanged,
}: {
  payoutId: number;
  isApprover: boolean;
  onChanged: () => void;
}) {
  const payout = useLoad(() => booksApi.payout(payoutId), String(payoutId));
  const approve = useAction();
  const p = payout.data;
  const changed = () => {
    payout.reload();
    onChanged();
  };

  return (
    <Card title={p ? `${p.channel} payout ${p.payout_ref}` : "Payout"} aside={p?.file_name}>
      <LoadState loading={payout.loading} error={payout.error} empty={!p}>
        {p ? (
          <>
            <div className="bkRow" style={{ margin: "6px 0" }}>
              <StatusPill status={p.status} />
              <span>Deposit {shortDate(p.deposit_date)}</span>
              <b>{money(p.net_cents)}</b>
              {p.file_amount_cents !== null && p.file_amount_cents !== p.net_cents ? (
                <span className="bkBad">File says {money(p.file_amount_cents)}</span>
              ) : null}
            </div>
            {p.failed_checks.map((check) => (
              <div key={check} className="acctWarn" style={{ margin: "4px 0" }}>
                {check}
              </div>
            ))}
            <div className="wide-table">
              <table className="bkTable bkStack">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Card</th>
                    <th className="num">Net</th>
                    <th className="num">Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {p.lines.map((line) => (
                    <tr key={line.id}>
                      <td className="bkStackName">
                        {line.raw_type} {line.order_number}
                        <div className="bkMuted">{line.title || line.description}</div>
                      </td>
                      <td className="bkStackName">
                        {line.card ? (
                          <>
                            {line.serials.join(", ")}
                            {line.cards_sold > line.serials.length ? ` · ${line.cards_sold} cards` : null}
                            <div className="bkMuted">
                              {line.serials.length > 1 ? "Sold as a lot" : line.card.description}
                            </div>
                          </>
                        ) : null}
                        {line.pile}
                        {line.review_reason ? (
                          <LineFix payoutId={p.id} line={line} canFix={p.status === "draft"} onFixed={changed} />
                        ) : null}
                      </td>
                      <td className="num" data-label="Net">
                        {money(line.net_cents)}
                      </td>
                      <td className="num" data-label="Profit">
                        {money(line.profit_cents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ErrorNote text={approve.error} />
            {p.status === "draft" ? (
              <div className="bkRow" style={{ marginTop: "10px" }}>
                {isApprover ? (
                  <button
                    className="btn"
                    disabled={approve.busy || p.failed_checks.length > 0}
                    onClick={() => approve.run(() => booksApi.approvePayout(p.id), changed)}
                  >
                    Approve: post the sales and cost of goods
                  </button>
                ) : (
                  <span className="bkMuted">The approver approves payouts.</span>
                )}
                {p.failed_checks.length ? <span className="bkMuted">Fix the failed checks first.</span> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </LoadState>
    </Card>
  );
}

/** A line the app could not place: show why, and for a sale let Jesse pick the card. */
function LineFix({
  payoutId,
  line,
  canFix,
  onFixed,
}: {
  payoutId: number;
  line: PayoutLine;
  canFix: boolean;
  onFixed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [serial, setSerial] = useState("");
  const [suggestions, setSuggestions] = useState<CardRow[] | null>(null);
  const action = useAction();
  const pick = (cardId: number) => action.run(() => booksApi.matchPayoutLine(payoutId, line.id, cardId), onFixed);
  const matchTyped = () =>
    action.run(async () => {
      const cards: { card_id: number; count: number }[] = [];
      for (const typed of pickedSerials(serial)) {
        const card = await getJson<CardRow>(`/api/inventory/cards/by-serial/${encodeURIComponent(typed.serial)}`);
        cards.push({ card_id: card.id, count: typed.count ?? 1 });
      }
      const [first] = cards;
      // One card without a number beside it: the line itself says how many were sold.
      if (cards.length === 1 && first && !pickedSerials(serial)[0]?.count) {
        await booksApi.matchPayoutLine(payoutId, line.id, first.card_id);
      } else {
        await booksApi.matchPayoutLot(payoutId, line.id, cards);
      }
    }, onFixed);
  const isSale = line.kind === "order";

  return (
    <div style={{ marginTop: "4px" }}>
      <div className="bkBad">{line.review_reason}</div>
      {canFix && isSale && !open ? (
        <button
          className="acctLink"
          onClick={() => {
            setOpen(true);
            action.run(async () => setSuggestions(await booksApi.cardSuggestions(payoutId, line.id)));
          }}
        >
          Pick the card
        </button>
      ) : null}
      {open ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }}>
          {(suggestions ?? []).map((card) => (
            <div key={card.id} className="bkRow">
              <button className="acctLink" disabled={action.busy} onClick={() => pick(card.id)}>
                {card.serial} · {card.description} · cost {money(card.cost_cents)}
              </button>
              <button
                className="acctLink"
                aria-label={`Add ${card.serial} to the lot`}
                disabled={action.busy || pickedSerials(serial).some((typed) => typed.serial === card.serial)}
                onClick={() => setSerial(`${serial.trim()} ${card.serial}`.trim())}
              >
                + lot
              </button>
            </div>
          ))}
          {suggestions?.length === 0 ? <span className="bkMuted">No card with a similar title.</span> : null}
          <div className="bkRow">
            <input
              className="in"
              placeholder="Serial, e.g. CL-000412"
              aria-label="Card serial"
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              style={{ flex: "1 1 160px" }}
            />
            <button className="btn2" disabled={action.busy || !serial.trim()} onClick={() => void matchTyped()}>
              {pickedSerials(serial).length > 1 ? "Use these cards" : "Use this serial"}
            </button>
          </div>
          <span className="bkMuted">Sold as a lot? Type every serial. Several out of a group: CL-000412 x3.</span>
          {uses("low_value") ? (
            <PilePick
              busy={action.busy}
              onPick={(pileId, count) =>
                void action.run(() => booksApi.matchPayoutPile(payoutId, line.id, pileId, count), onFixed)
              }
            />
          ) : null}
          <ErrorNote text={action.error} />
        </div>
      ) : null}
    </div>
  );
}

/** Low-value cards nobody logged one by one: which pile, and how many were sold in all. */
function PilePick({ busy, onPick }: { busy: boolean; onPick: (pileId: number | null, count: number) => void }) {
  const lowValue = useLoad(() => loadLowValueCards());
  const [pileId, setPileId] = useState("");
  const [count, setCount] = useState("");
  const cards = Number(count);
  return (
    <div className="bkRow">
      <select className="in" aria-label="Low-value pile" value={pileId} onChange={(e) => setPileId(e.target.value)}>
        <option value="">Low-value cards</option>
        {(lowValue.data?.piles ?? []).map((pile) => (
          <option key={pile.id} value={pile.id}>
            {pile.name}
          </option>
        ))}
      </select>
      <input
        className="in"
        inputMode="numeric"
        placeholder="How many"
        aria-label="How many low-value cards"
        value={count}
        onChange={(e) => setCount(e.target.value)}
        style={{ width: "90px" }}
      />
      <button
        className="btn2"
        disabled={busy || !Number.isInteger(cards) || cards < 1}
        onClick={() => onPick(pileId ? Number(pileId) : null, cards)}
      >
        Count them out
      </button>
    </div>
  );
}
