// Every box for one card on the add-inventory forms. `CardBasics` holds the required ones; `CardMore` holds the rest,
// in groups that fold away. Boxes the scan was not sure about are marked until someone changes them.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { offeredSports, placesToAssign } from "../cards/cardEditLogic";
import {
  FLAG_FIELDS,
  GRADING_FIELDS,
  NOT_APPLICABLE,
  NOTES_FIELD,
  PLAYER_FIELD,
  PRINTED_FIELDS,
  TEAM_FIELD,
  notApplicable,
  type FlagFact,
  type TextFact,
  type TextFactField,
} from "../cards/cardFacts";
import {
  isSealed,
  KIND_WORDS,
  asksKind,
  hasFact,
  hasSport,
  offeredKinds,
  playerLabel,
  sportLabel,
  type CardKind,
} from "../cards/kinds";
import { TeamBox } from "../cards/TeamBox";
import { PlayerBox, TitleBox } from "../suggest/FormBoxes";
import "./addCards.css";
import {
  LONGEST_TITLE,
  PICTURE_TYPES,
  changeFact,
  changeKind,
  changeSport,
  changeTitle,
  entryTitle,
  isCardGroup,
  keepTeam,
  startReading,
  type CardEntry,
  type CardPictures,
} from "./cardEntryLogic";
import { readIntoEntry } from "./cardScanApi";

/** The team is not among them: it is next to the sport. */
const MORE_PRINTED_FIELDS = PRINTED_FIELDS.filter((field) => field !== TEAM_FIELD);

export type ChangeEntry = (update: (entry: CardEntry) => CardEntry) => void;

interface Props {
  entry: CardEntry;
  /** "Card 3": goes in front of each box's name, because the page has the same boxes for every card. */
  name: string;
  change: ChangeEntry;
}

interface BasicsProps extends Props {
  askCount: boolean;
  /** Left out: nobody is asked (#582). */
  priceLabel?: string;
}

export function CardBasics({ entry, name, change, askCount, priceLabel }: BasicsProps) {
  const isGroup = isCardGroup(entry);
  const needsPlayer = !isGroup && entry.kind !== "other";
  return (
    <>
      <Box label="Card title *" className="wide">
        <TitleBox
          maxLength={LONGEST_TITLE}
          value={entry.title}
          placeholder={entryTitle(entry) || "Year, set, player, number"}
          ariaLabel={`${name} title`}
          onChange={(title) => change((card) => changeTitle(card, title))}
        />
        {!entry.title.trim() && entryTitle(entry) ? (
          <span className="entry-note">Will be saved as: {entryTitle(entry)}</span>
        ) : null}
      </Box>
      {asksKind(entry.kind) ? (
        <Box label="What it is">
          <KindPicker
            label={`${name} what it is`}
            value={entry.kind}
            onPick={(kind) => change((card) => changeKind(card, kind))}
          />
        </Box>
      ) : null}
      {hasFact(entry.kind, "player") ? (
        <Box
          label={needsPlayer ? `${playerLabel(entry.kind)} *` : playerLabel(entry.kind)}
          unsure={entry.unsure.includes(PLAYER_FIELD.name)}
        >
          <PlayerBox
            maxLength={PLAYER_FIELD.maxLength}
            value={entry.facts.player}
            placeholder={PLAYER_FIELD.placeholder}
            ariaLabel={`${name} ${playerLabel(entry.kind).toLowerCase()}`}
            onChange={(player) => change((card) => changeFact(card, PLAYER_FIELD.name, player))}
          />
        </Box>
      ) : null}
      {hasSport(entry.kind) ? (
        <Box label={`${sportLabel(entry.kind)} *`} unsure={entry.unsure.includes("sport")}>
          <SportPicker
            kind={entry.kind}
            label={`${name} ${sportLabel(entry.kind).toLowerCase()}`}
            value={entry.sport}
            onPick={(sport) => change((card) => changeSport(card, sport))}
          />
        </Box>
      ) : null}
      {hasFact(entry.kind, "team") ? <TextFactBox field={TEAM_FIELD} {...{ entry, name, change }} /> : null}
      {priceLabel ? (
        <Box label={isGroup ? `${priceLabel} for the group *` : `${priceLabel} *`}>
          <input
            className="in"
            inputMode="decimal"
            value={entry.price}
            placeholder="$0.00"
            aria-label={`${name} price`}
            onChange={(e) => change((card) => ({ ...card, price: e.target.value }))}
          />
        </Box>
      ) : null}
      {askCount ? (
        <Box label={isSealed(entry.kind) ? "How many" : "How many cards"}>
          <input
            className="in"
            inputMode="numeric"
            value={entry.count}
            placeholder="1"
            aria-label={`${name} count`}
            onChange={(e) => change((card) => ({ ...card, count: e.target.value }))}
          />
        </Box>
      ) : null}
      <Box label="Assigned to">
        <AssignedToPicker
          label={`${name} assigned to`}
          value={entry.assignedTo}
          onPick={(assignedTo) => change((card) => ({ ...card, assignedTo }))}
        />
      </Box>
    </>
  );
}

export function CardMore({ entry, name, change, startOpen }: Props & { startOpen: boolean }) {
  const shared = { entry, name, change };
  const has = ({ name: fact }: { name: TextFact | FlagFact }) => hasFact(entry.kind, fact);
  const printedFields = MORE_PRINTED_FIELDS.filter(has);
  const flagFields = FLAG_FIELDS.filter(has);
  const printed = printedFields.filter((field) => entry.facts[field.name]).length;
  const flags = flagFields.filter((field) => entry.facts[field.name]).length;
  const grading = GRADING_FIELDS.filter((field) => entry.facts[field.name]).length;
  // A box that is ruled out is not one to fill in.
  const applies = (fields: TextFactField[]) => fields.filter((field) => !notApplicable(entry.facts, field.name)).length;
  const selling = [entry.location, entry.listedPrice, entry.listedDate, entry.facts.notes];
  return (
    <div className="entry-more">
      <CardPictureBoxes {...shared} />
      <Group
        title="Card details"
        filled={printed + flags}
        of={applies(printedFields) + flagFields.length}
        {...{ startOpen }}
      >
        {printedFields.map((field) => (
          <TextFactBox key={field.name} field={field} {...shared} />
        ))}
        {flagFields.map((field) => (
          <label
            key={field.name}
            className={entry.unsure.includes(field.name) ? "purchase-check entry-unsure" : "purchase-check"}
          >
            <input
              type="checkbox"
              checked={entry.facts[field.name]}
              aria-label={`${name} ${field.label}`}
              onChange={(e) => change((card) => changeFact(card, field.name, e.target.checked))}
            />
            <span>{field.label}</span>
          </label>
        ))}
      </Group>
      {hasFact(entry.kind, "grade") ? (
        <Group title="Grading and condition" filled={grading} of={applies(GRADING_FIELDS)} {...{ startOpen }}>
          {GRADING_FIELDS.map((field) => (
            <TextFactBox key={field.name} field={field} {...shared} />
          ))}
        </Group>
      ) : null}
      <Group title="Selling and notes" filled={selling.filter(Boolean).length} of={selling.length} {...{ startOpen }}>
        <Box label="Location">
          <input
            className="in"
            maxLength={60}
            value={entry.location}
            placeholder="Binder 2"
            aria-label={`${name} location`}
            onChange={(e) => change((card) => ({ ...card, location: e.target.value }))}
          />
        </Box>
        <Box label="Listed price">
          <input
            className="in"
            inputMode="decimal"
            value={entry.listedPrice}
            placeholder="$0.00"
            aria-label={`${name} listed price`}
            onChange={(e) => change((card) => ({ ...card, listedPrice: e.target.value }))}
          />
        </Box>
        <Box label="Listed date (only if it's up for sale)">
          <input
            className="in"
            type="date"
            value={entry.listedDate}
            aria-label={`${name} listed date`}
            onChange={(e) => change((card) => ({ ...card, listedDate: e.target.value }))}
          />
        </Box>
        <TextFactBox field={NOTES_FIELD} {...shared} />
      </Group>
    </div>
  );
}

/** How the card's scan is going, in one line. */
export function ScanNote({ entry }: { entry: CardEntry }) {
  if (entry.scan === "none") return null;
  if (entry.scan === "failed") {
    return (
      <div role="alert" className="purchase-error">
        {entry.scanError}
      </div>
    );
  }
  if (entry.scan === "kept") {
    return (
      <div role="status" className="entry-note">
        Picture added. Fill in the boxes.
      </div>
    );
  }
  const read = entry.unsure.length
    ? "Filled in from the picture. Check the yellow boxes."
    : "Filled in from the picture. Give it a quick check.";
  return (
    <div role="status" className="entry-note">
      {entry.scan === "reading" ? "Reading the card…" : read}
    </div>
  );
}

export function KindPicker(props: { label: string; value: CardKind; onPick: (kind: CardKind) => void }) {
  return (
    <select
      className="in"
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onPick(event.target.value as CardKind)}
    >
      {offeredKinds(props.value).map((kind) => (
        <option key={kind} value={kind}>
          {KIND_WORDS[kind]}
        </option>
      ))}
    </select>
  );
}

export function SportPicker(props: { kind?: CardKind; label: string; value: string; onPick: (sport: string) => void }) {
  return (
    <select
      className="in"
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onPick(event.target.value)}
    >
      <option value="">Pick one</option>
      {offeredSports(props.value, props.kind)
        .filter((sport) => sport.name)
        .map((sport) => (
          <option key={sport.name} value={sport.name}>
            {sport.name}
          </option>
        ))}
    </select>
  );
}

export function AssignedToPicker(props: { label: string; value: string; onPick: (name: string) => void }) {
  return (
    <select
      className="in"
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onPick(event.target.value)}
    >
      {placesToAssign().map((choice) => (
        <option key={choice} value={choice}>
          {choice || "Not decided yet"}
        </option>
      ))}
    </select>
  );
}

function TextFactBox({ entry, name, change, field }: Props & { field: TextFactField }) {
  const value = entry.facts[field.name];
  const box = {
    className: "in",
    value,
    "aria-label": `${name} ${field.label.toLowerCase()}`,
    onChange: (event: { target: { value: string } }) =>
      change((card) => changeFact(card, field.name, event.target.value)),
  };
  return (
    <Box label={field.label} unsure={entry.unsure.includes(field.name)}>
      {notApplicable(entry.facts, field.name) ? (
        <span className="not-applicable">{NOT_APPLICABLE}</span>
      ) : field === TEAM_FIELD ? (
        <TeamBox
          sport={entry.sport}
          value={value}
          maxLength={field.maxLength}
          ariaLabel={box["aria-label"]}
          review={entry.teamToCheck}
          onKeep={() => change(keepTeam)}
          onChange={(team) => change((card) => changeFact(card, field.name, team))}
        />
      ) : field.choices ? (
        <select {...box}>
          {/* A scan can name a grader that is not in the list. */}
          {[...new Set([...field.choices, value])].map((choice) => (
            <option key={choice} value={choice}>
              {choice || "—"}
            </option>
          ))}
        </select>
      ) : (
        <input {...box} maxLength={field.maxLength} placeholder={field.placeholder} />
      )}
    </Box>
  );
}

function CardPictureBoxes({ entry, name, change }: Props) {
  const add = (side: "front" | "back", picture: File | undefined) => {
    if (!picture) return;
    const front = side === "front" ? picture : entry.front;
    if (!front) {
      change((card) => ({ ...card, back: picture }));
      return;
    }
    const pictures: CardPictures = { front, back: side === "back" ? picture : entry.back };
    change((card) => startReading(card, pictures));
    void readIntoEntry(pictures, change);
  };
  return (
    <div className="entry-pictures">
      {(["front", "back"] as const).map((side) => (
        <label key={side} className="entry-picture">
          {entry[side] ? <Picture file={entry[side]} name={`${name} ${side}`} /> : <span>+ {side}</span>}
          <input
            type="file"
            accept={PICTURE_TYPES}
            aria-label={`${name} ${side} picture`}
            onChange={(event) => {
              add(side, event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
      ))}
    </div>
  );
}

/** The picture itself. Its address only works in this tab, and is let go when the picture changes. */
function Picture({ file, name }: { file: File; name: string }) {
  const image = useRef<HTMLImageElement>(null);
  const [unshowable, setUnshowable] = useState<File | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // Chrome and Edge can't show iPhone photos before the server has made them JPEGs.
  if (unshowable === file) return <span className="entry-picture-name">✓ {file.name}</span>;
  return <img ref={image} alt={name} onError={() => setUnshowable(file)} />;
}

function Group(props: { title: string; filled: number; of: number; startOpen: boolean; children: ReactNode }) {
  return (
    <details className="entry-group" open={props.startOpen}>
      <summary>
        {props.title}{" "}
        <span className="entry-note">
          optional, {props.filled} of {props.of} filled
        </span>
      </summary>
      <div className="entry-grid">{props.children}</div>
    </details>
  );
}

function Box(props: { label: string; unsure?: boolean; className?: string; children: ReactNode }) {
  const classes = ["entry-box", props.className, props.unsure ? "entry-unsure" : ""];
  return (
    <label className={classes.filter(Boolean).join(" ")}>
      <span className="lbl">{props.label}</span>
      {props.children}
    </label>
  );
}
