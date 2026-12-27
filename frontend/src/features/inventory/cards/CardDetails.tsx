// Card details for a real card (GET /api/inventory/cards/:id), opened from the card table.
// Locked by default. "Edit" unlocks every field a person may change. The sport can be picked in its box or with
// the ball badge at the top (tap it while editing). "Lock and save" saves and flashes each changed field gold.
// Cost and status are shown but never edited here: they change only through bookkeeping events.
// A new sport also goes on the player's other cards; the screen shows the name it will look for and how many match.

import { uses } from "../../../lib/features";
import { useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { ApiError } from "../../../lib/apiClient";
import { useClickAway } from "../../../lib/useClickAway";
import { Overlay } from "../../../lib/Overlay";
import { useEscapeToClose } from "../../../lib/useEscape";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import "../inventory.css";
import { playerInTitle } from "../playerInTitle";
import { formatCents } from "../purchase/purchaseLogic";
import { canWriteOff } from "../returns/refundLogic";
import { PlayerBox, TitleBox } from "../suggest/FormBoxes";
import {
  placesToAssign,
  FIELD_LABELS,
  MULTI_SPORT,
  YES,
  changedFields,
  sportIcon,
  fieldLabel,
  offeredSports,
  withKind,
  draftOf,
  draftProblems,
  updateBody,
  type CardDraft,
  type CardRecord,
  type EditableField,
} from "./cardEditLogic";
import { FLAG_FIELDS, NOT_APPLICABLE, TEXT_FACT_FIELDS, notApplicable, type TextFact } from "./cardFacts";
import { flyBack, growFrom, type Spot } from "./cardMotion";
import { KIND_WORDS, asksKind, hasFact, hasSport, isSealed, offeredKinds, sportLabel, type CardKind } from "./kinds";
import { CardMoney } from "./CardMoney";
import { CardPictures } from "./CardPictures";
import { TeamBox } from "./TeamBox";
import { loadTeams, wrongSport } from "./teams";
import { EbayListing } from "./EbayListing";
import { SeeOnEbay } from "./SeeOnEbay";
import { OpenSealedModal } from "./OpenSealedModal";
import { Openings } from "./Openings";
import { canOpen } from "./openingLogic";
import { dayLabel } from "../../performance/dateRange";
import { SoldOnEbay } from "./SoldOnEbay";
import { countPlayerCards, loadCard, saveCard } from "./cardsApi";
import { statusLabel } from "./cardTableLogic";
import { playerToUpdate } from "./playerSport";

const TEXT_FIELDS: EditableField[] = ["description", "lot", "location"];
const DATE_FIELDS: EditableField[] = ["purchase_date", "listed_date"];

/** Says which cards the new sport will go on, before it is saved. */
function spreadLabel(player: string | null, matching: number | null): string {
  if (player === null) return "Only this card will change.";
  if (matching === null) return "Counting their cards…";
  return `${matching} card${matching === 1 ? " has" : "s have"} "${player}" in the title.`;
}

interface Props {
  cardId: number;
  onClose: () => void;
  /** Tells the table to load again after a save. */
  onSaved: () => void;
  /** Where the card's row is on screen now, so the screen can open out of it and fly back into it. */
  spotOf: () => Spot | null;
  /** Opens the form for a card that is lost, damaged or given away. Left out where there is no room for it. */
  onLeaving?: (card: CardRecord) => void;
}

export function CardDetails({ cardId, onClose, onSaved, spotOf, onLeaving }: Props) {
  const loaded = useLoad(() => loadCard(cardId), String(cardId));
  const [shown, setShown] = useState<CardRecord | null>(null);
  const [draft, setDraft] = useState<CardDraft | null>(null);
  const [flash, setFlash] = useState<{ fields: EditableField[]; run: number }>({ fields: [], run: 0 });
  const [opening, setOpening] = useState(false);
  const [player, setPlayer] = useState("");
  const teams = useLoad(loadTeams);
  const [pickingSport, setPickingSport] = useState(false);
  const sportPicker = useClickAway(pickingSport, () => setPickingSport(false));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const grown = useRef(false);
  const ready = loaded.data !== null;
  const card = shown ?? loaded.data;
  const newSport = card && draft && draft.sport !== card.sport ? draft.sport : "";
  // Their other cards too is changing many cards at once.
  const spreadTo = can("bulk_change") ? playerToUpdate(newSport, player) : null;
  const playerCards = useLoad(async () => (spreadTo ? countPlayerCards(spreadTo) : null), spreadTo ?? "");

  // Open out of the row once the card has loaded.
  useLayoutEffect(() => {
    if (!ready || grown.current) return;
    grown.current = true;
    growFrom(cardRef.current, overlayRef.current, spotOf());
  }, [ready, spotOf]);

  const close = () => flyBack(cardRef.current, overlayRef.current, spotOf(), onClose);
  useEscapeToClose(close);

  if (!card) {
    return (
      <Overlay label="Card details" ref={overlayRef}>
        <div className="card purchase-card">{loaded.error || "Loading the card…"}</div>
      </Overlay>
    );
  }

  const showChange = (next: Partial<CardRecord>) => {
    setShown({ ...card, ...next });
    onSaved();
  };
  const editing = draft !== null;
  const values = draft ?? draftOf(card);
  const kind = values.kind as CardKind;
  // Only when one of the two is being changed: an old pair doesn't stop an unrelated edit.
  const sportChanged = draft !== null && draft.sport !== card.sport;
  const teamMisfit =
    draft !== null && (sportChanged || draft.team !== card.team) && wrongSport(teams.data, draft.sport, draft.team);
  const problems = draft ? draftProblems(draft) : [];
  if (teamMisfit) problems.push(`The team isn't a ${draft.sport} team. Pick another or clear it.`);

  const unlock = () => {
    setDraft(draftOf(card));
    setPlayer(playerInTitle(card.description));
    setError(null);
  };

  const lockAndSave = async () => {
    if (!draft || problems.length > 0) return;
    const fields = changedFields(card, draft);
    setBusy(true);
    setError(null);
    try {
      let next: CardRecord = card;
      if (fields.length > 0) {
        const body = updateBody(card, draft);
        next = await saveCard(card.id, spreadTo ? { ...body, sport_for_player: spreadTo } : body);
        onSaved();
      }
      setShown(next);
      setDraft(null);
      setError(next.ebay_price_problems?.join(" ") || null);
      setPickingSport(false);
      setFlash({ fields, run: flash.run + 1 });
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  const field = (name: EditableField, input: ReactElement, display: string) => (
    <label
      key={`${name}-${flash.run}`}
      className={flash.fields.includes(name) ? "card-field card-field-changed" : "card-field"}
    >
      <span className="lbl">{fieldLabel(name, kind)}</span>
      {TEXT_FACT_FIELDS.some((fact) => fact.name === name) && notApplicable(values, name as TextFact) ? (
        <span className="card-field-value not-applicable">{NOT_APPLICABLE}</span>
      ) : editing ? (
        input
      ) : (
        <span className="card-field-value">{display || "—"}</span>
      )}
    </label>
  );
  const set = (name: EditableField, value: string) => draft && setDraft({ ...draft, [name]: value });
  const textInput = (name: EditableField, type = "text") => (
    <input className="in" type={type} value={values[name]} onChange={(e) => set(name, e.target.value)} />
  );
  const factInput = ({ name, maxLength, choices }: (typeof TEXT_FACT_FIELDS)[number]) =>
    choices ? (
      pick(name, choices)
    ) : (
      <input className="in" maxLength={maxLength} value={values[name]} onChange={(e) => set(name, e.target.value)} />
    );
  const pick = (name: EditableField, options: string[]) => (
    <select className="in" value={values[name]} onChange={(e) => set(name, e.target.value)}>
      {[...new Set(["", ...options, values[name]])].map((option) => (
        <option key={option} value={option}>
          {option || "—"}
        </option>
      ))}
    </select>
  );

  if (opening && canOpen(card)) {
    const done = (box: CardRecord, problem: string) => {
      showChange(box);
      setOpening(false);
      setError(problem || null);
    };
    return <OpenSealedModal box={card} onOpened={done} onClose={() => setOpening(false)} />;
  }

  return (
    <Overlay label={`Card ${card.serial}`} ref={overlayRef} onClickBeside={close}>
      <div className={card.photos.length ? "card purchase-card with-photos" : "card purchase-card"} ref={cardRef}>
        <div className="purchase-head">
          <div>
            <div className="card-table-serial">{card.serial}</div>
            <span className={`chip card-status card-status-${card.status}`}>{statusLabel(card)}</span>
          </div>
          <div className="card-details-actions">
            <div className="card-sport" ref={sportPicker} hidden={!hasSport(kind)}>
              <button
                key={`sport-${flash.run}`}
                className={[
                  "card-sport-badge",
                  editing ? "editing" : "",
                  values.sport ? "" : "none",
                  flash.fields.includes("sport") ? "card-field-changed" : "",
                ].join(" ")}
                onClick={() => editing && setPickingSport(!pickingSport)}
                aria-label={`${sportLabel(kind)}: ${values.sport || "none"}.${editing ? " Tap to change." : " Edit to change."}`}
                title={values.sport || `No ${sportLabel(kind).toLowerCase()}`}
              >
                {sportIcon(values.sport)}
              </button>
              {editing && pickingSport ? (
                <div className="card-sport-pick">
                  {offeredSports(values.sport, kind).map((sport) => (
                    <button
                      key={sport.name}
                      className={sport.name === values.sport ? "card-sport-option on" : "card-sport-option"}
                      onClick={() => {
                        set("sport", sport.name);
                        setPickingSport(false);
                      }}
                    >
                      <span className="card-sport-option-icon">{sport.icon}</span>
                      <span>{sport.name || `No ${sportLabel(kind).toLowerCase()}`}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {editing ? (
              <button className="btn" disabled={problems.length > 0 || busy} onClick={lockAndSave}>
                {busy ? "Saving…" : "🔓 Lock and save"}
              </button>
            ) : (
              <>
                {canOpen(card) && can("edit_cards") ? (
                  <button className="btn2" onClick={() => setOpening(true)}>
                    Open it
                  </button>
                ) : null}
                {onLeaving && canWriteOff(card) && can("bulk_change") ? (
                  <button className="btn2" onClick={() => onLeaving(card)}>
                    Lost or given away
                  </button>
                ) : null}
                <button className="btn2" hidden={!can("edit_cards")} onClick={unlock}>
                  🔒 Edit
                </button>
              </>
            )}
            <button className="btn2" onClick={close} aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        <CardPictures cardId={card.id} serial={card.serial} sides={card.photos} />

        <div className="card-details-grid">
          {editing ? (
            <TitleBox
              className="card-field"
              label={FIELD_LABELS.description}
              value={values.description}
              onChange={(title) => set("description", title)}
            />
          ) : (
            field("description", textInput("description"), card.description)
          )}
          {asksKind(card.kind)
            ? field(
                "kind",
                <select
                  className="in"
                  value={kind}
                  onChange={(e) => draft && setDraft(withKind(draft, e.target.value as CardKind))}
                >
                  {offeredKinds(card.kind).map((each) => (
                    <option key={each} value={each}>
                      {KIND_WORDS[each]}
                    </option>
                  ))}
                </select>,
                KIND_WORDS[kind],
              )
            : null}
          {hasSport(kind)
            ? field(
                "sport",
                pick(
                  "sport",
                  offeredSports("", kind).map((sport) => sport.name),
                ),
                card.sport ? `${sportIcon(card.sport)} ${card.sport}` : "",
              )
            : null}
          {hasFact(kind, "team") &&
            field(
              "team",
              <TeamBox
                sport={values.sport}
                value={values.team}
                maxLength={60}
                review={sportChanged}
                onChange={(team) => set("team", team)}
              />,
              card.team,
            )}
          {newSport && newSport !== MULTI_SPORT && can("bulk_change") ? (
            <div className="card-field">
              <PlayerBox label="Player (all their cards get this sport)" value={player} onChange={setPlayer} />
              <span className="lbl">{spreadLabel(spreadTo, playerCards.loading ? null : playerCards.data)}</span>
            </div>
          ) : null}
          {TEXT_FIELDS.slice(1).map((name) => field(name, textInput(name), values[name]))}
          {DATE_FIELDS.map((name) => field(name, textInput(name, "date"), values[name]))}
          {field(
            "listed_price",
            textInput("listed_price"),
            card.listed_price_cents === null ? "" : formatCents(card.listed_price_cents),
          )}
          {field("assigned_to", pick("assigned_to", placesToAssign()), card.assigned_to)}
          {TEXT_FACT_FIELDS.filter((fact) => fact.name !== "team" && hasFact(kind, fact.name)).map((fact) =>
            field(fact.name, factInput(fact), values[fact.name]),
          )}
          {FLAG_FIELDS.filter(({ name }) => hasFact(kind, name)).map(({ name }) =>
            field(name, pick(name, [YES]), values[name]),
          )}
          {card.cost_cents === undefined ? null : (
            <div className="card-field">
              <span className="lbl">Total cost (changes only through bookkeeping)</span>
              <span className="card-field-value">
                {formatCents(card.cost_cents)}
                {card.group_count > 1 ? ` for ${card.group_count}${isSealed(kind) ? "" : " cards"}` : ""}
              </span>
            </div>
          )}
          <CardMoney card={card} />
          {card.not_received_on ? (
            <div className="card-field">
              <span className="lbl">Buyer says it hasn't arrived</span>
              <span className="card-field-value">
                Told eBay on {dayLabel(card.not_received_on, true)}. See Returns and lost cards.
              </span>
            </div>
          ) : null}
          {editing ? null : (
            <>
              <EbayListing card={card} onListed={showChange} />
              <SoldOnEbay card={card} onChanged={showChange} />
              {isSealed(kind) ? <Openings card={card} onChanged={showChange} /> : null}
            </>
          )}
          {uses("ebay") && card.ebay_search_url && card.ebay_sold_search_url ? (
            <div className="card-field">
              <span className="lbl">Others like it</span>
              <span className="card-field-value">
                <SeeOnEbay forSale={card.ebay_search_url} sold={card.ebay_sold_search_url} />
              </span>
            </div>
          ) : null}
          {uses("whatnot") || card.times_shown ? (
            <div className="card-field">
              <span className="lbl">Times shown on Whatnot</span>
              <span className="card-field-value">{card.times_shown}</span>
            </div>
          ) : null}
          {Object.entries(card.extra_fields ?? {}).map(([heading, words]) => (
            <div key={heading} className="card-field">
              <span className="lbl">{heading}</span>
              <span className="card-field-value card-extra-field">{words}</span>
            </div>
          ))}
        </div>

        {flash.run > 0 && !editing ? (
          <div className="lbl">
            {flash.fields.length === 0
              ? "Locked. Nothing changed."
              : `Saved ${flash.fields.length} field(s), shown in gold. Check they're right.`}
          </div>
        ) : null}
        {problems.map((problem) => (
          <div key={problem} role="alert" className="purchase-error">
            {problem}
          </div>
        ))}
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
    </Overlay>
  );
}
