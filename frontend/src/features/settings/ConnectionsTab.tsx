// Settings › Connections (#211, #440): at the top, in one line each, whether CARDLOT is connected to every service. Below,
// a card for each with what it's for and one button. "Connected" is only said once the server really reached it.

import { useEffect, useState } from "react";
import { mayFollow } from "../../lib/access";
import { CONNECTION_NAMES, type Connection, type FileService } from "../../lib/connections";
import { usesChannel } from "../../lib/features";
import { goTo, PAYOUTS } from "../../lib/goTo";
import { serverTime } from "../../lib/serverTime";
import { usePracticeCopy } from "../../lib/usePracticeCopy";
import { can } from "../../lib/whoIsIn";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { BankCard } from "./BankCard";
import { BANK_GUIDE, BANK_KEYS_GUIDE } from "./bankGuide";
import { ConnectionGuide, type Guide } from "./ConnectionGuide";
import "./connections.css";
import {
  canCheck,
  checkConnection,
  disconnect,
  loadConnections,
  loadPlaces,
  type ConnectionState,
} from "./connectionsApi";
import { EBAY_GUIDE, EBAY_KEYS_GUIDE, POLICIES_STEP } from "./ebayGuide";
import { FileCards } from "./FileCards";
import { NotUsedCard } from "./NotUsedCard";
import { OwnKeysCard } from "./OwnKeysCard";
import { WHATNOT_GUIDE } from "./whatnotGuide";
import { YOUTUBE_CHANNEL_GUIDE, YOUTUBE_GUIDE } from "./youtubeGuide";

const GUIDES: Record<Connection, Guide> = {
  bank: BANK_GUIDE,
  ebay: EBAY_GUIDE,
  whatnot: WHATNOT_GUIDE,
  youtube: YOUTUBE_GUIDE,
};
/** CARDLOT's own keys, which come before a person can sign in. */
const KEYS_GUIDES: Partial<Record<Connection, Guide>> = { bank: BANK_KEYS_GUIDE, ebay: EBAY_KEYS_GUIDE };

export interface Opening {
  guide: Guide;
  /** At this step. Left out, where they left it. */
  from?: number;
}

/** With a key of CARDLOT's own, YouTube's guide is only about the channel (#463). */
const guideFor = (row: ConnectionState): Guide =>
  row.key === "youtube" && row.can_sign_in ? YOUTUBE_CHANNEL_GUIDE : GUIDES[row.key];

/** What a service's button opens. Null when only whoever runs this CARDLOT can do the next thing. */
function openingFor(row: ConnectionState): Opening | null {
  const keys = KEYS_GUIDES[row.key];
  if (keys && !row.can_sign_in) return row.takes_keys ? { guide: keys } : null;
  // CARDLOT knows how far eBay is. The step they left at may be from before the sign-in ended.
  if (row.key === "ebay") return { guide: EBAY_GUIDE, from: needsPolicies(row) ? POLICIES_STEP : 0 };
  return { guide: guideFor(row) };
}

const needsPolicies = (row: ConnectionState) => row.key === "ebay" && row.state === "connected" && row.unfinished;
const SIGNS = { connected: "✓", by_file: "✓", not_connected: "○", not_checked: "…", broken: "!" };

interface Props {
  /** The service whose guide, or whose card for files, a button elsewhere asked for. */
  asked?: Connection | `${FileService}_file` | null;
  /** To the page with that button. */
  goBack?: () => void;
}

export function ConnectionsTab({ asked = null, goBack }: Props) {
  const loaded = useLoad(loadConnections);
  // Without the steps people left at, the page only doesn't say how far they are.
  const places = useLoad(() => loadPlaces().catch(() => ({}) as Record<string, number>));
  const [opened, setOpened] = useState<Opening | null>(null);
  const isPracticeCopy = usePracticeCopy();
  const askedRow = can("connect") && !isPracticeCopy ? loaded.data?.find((row) => row.key === asked) : undefined;
  const askedFor = askedRow ? openingFor(askedRow) : null;
  const open = opened ?? askedFor;
  if (open) {
    return (
      <ConnectionGuide
        guide={open.guide}
        from={open.from}
        close={() => {
          if (!opened && goBack) return goBack();
          setOpened(null);
          loaded.reload();
          places.reload();
        }}
      />
    );
  }
  if (!loaded.data) return <section className="card">{loaded.error || "Loading…"}</section>;
  const rows = loaded.data.filter((row) => row.state !== "not_connected" || usesChannel(row.key));
  return (
    <>
      <Connections rows={rows} places={places.data ?? {}} reload={loaded.reload} openGuide={setOpened} />
      <FileCards
        asked={asked?.endsWith("_file") ? (asked.replace("_file", "") as FileService) : null}
        goBack={goBack}
      />
      <NotUsedCard changed={loaded.reload} />
    </>
  );
}

interface ConnectionsProps {
  rows: ConnectionState[];
  /** The step each guide was left at, by its id. */
  places: Record<string, number>;
  reload: () => void;
  openGuide: (opening: Opening) => void;
}

/** Who still has to approve the person, such as "Plaid", or "". */
function approvalFrom(row: ConnectionState, places: Record<string, number>): string {
  const guide = row.state === "not_connected" ? openingFor(row)?.guide : undefined;
  return (guide && guide.steps[(places[guide.id] ?? 0) - 1]?.waitingFor) ?? "";
}

function Connections({ rows, places, reload, openGuide }: ConnectionsProps) {
  const isPracticeCopy = usePracticeCopy();
  const { busy, error, run } = useAction();
  const waiting = rows.filter((row) => row.state === "not_checked" && canCheck(row.key)).map((row) => row.key);
  const waitingFor = waiting.join();

  // The page opens at once, and whoever wasn't reached yet is asked now.
  useEffect(() => {
    if (!waitingFor) return;
    let here = true;
    Promise.allSettled(waitingFor.split(",").map((key) => checkConnection(key as Connection))).then(
      () => here && reload(),
    );
    return () => {
      here = false;
    };
  }, [waitingFor, reload]);

  const connected = rows.filter((row) => row.state === "connected").length;
  // Someone who brings in the bank's files has nothing left to connect there.
  const toConnect = rows.filter((row) => row.state !== "by_file").length;
  const buttonFor = (row: ConnectionState) =>
    isPracticeCopy ? null : (
      <ConnectButton
        row={row}
        busy={busy}
        openGuide={openGuide}
        tryAgain={() => void run(() => checkConnection(row.key), reload)}
      />
    );
  return (
    <>
      <section className="card connections-now" aria-label="What is connected">
        <div className="connections-head">
          <h2 className="h2">Connections</h2>
          <b>
            {connected} of {toConnect} connected
          </b>
        </div>
        <p className="set-about">
          Every one is optional. Connect only what you use, and come back any time for the rest.
        </p>
        {isPracticeCopy ? (
          <p>This is a practice copy. It connects to nothing, so your real accounts are safe.</p>
        ) : null}
        <ul className="connections-lines" aria-live="polite">
          {rows.map((row) => (
            <li key={row.key} className={row.state === "broken" ? "connection-line-broken" : undefined}>
              <span className={`connection-sign connection-sign-${row.state}`} aria-hidden="true">
                {SIGNS[row.state]}
              </span>
              <span className="connection-words">
                <b>{lineFor(row, approvalFrom(row, places))}</b> {moreAbout(row, approvalFrom(row, places))}
              </span>
              {row.state === "by_file" || (row.state === "connected" && !needsPolicies(row)) ? null : buttonFor(row)}
            </li>
          ))}
        </ul>
        <ErrorNote text={error} />
      </section>
      <div className="connections-cards">
        {rows.map((row) =>
          row.key === "bank" && !isPracticeCopy ? (
            <BankCard
              key={row.key}
              row={row}
              reload={reload}
              signIn={openingFor(row) ? buttonFor(row) : null}
              addBank={() => openGuide({ guide: BANK_GUIDE })}
            />
          ) : (
            <ConnectionCard key={row.key} row={row} reload={reload} openGuide={openGuide} button={buttonFor(row)} />
          ),
        )}
      </div>
      {isPracticeCopy ? null : <OwnKeysCard rows={rows} guides={KEYS_GUIDES} openGuide={openGuide} reload={reload} />}
    </>
  );
}

function lineFor({ key, state }: ConnectionState, waiting: string): string {
  const { to } = CONNECTION_NAMES[key];
  if (waiting) return `Waiting for ${waiting}.`;
  if (state === "by_file") return "You bring in your bank's files.";
  if (state === "connected") return `You're connected to ${to}.`;
  if (state === "not_checked") return `Checking the connection to ${to}…`;
  if (state === "broken") return `The connection to ${to} needs you.`;
  return `You're not connected to ${to} yet.`;
}

function moreAbout(row: ConnectionState, waiting: string): string {
  if (row.state === "broken") return row.problem;
  if (waiting) return "It sends you an email. Then go on here.";
  if (needsPolicies(row)) return "Choose your policies to list a card.";
  if (row.state === "by_file") return row.checked_at ? `The last one came in ${ago(serverTime(row.checked_at))}.` : "";
  return lastChecked(row);
}

function lastChecked({ checked_at }: ConnectionState): string {
  return checked_at ? `Last checked ${ago(serverTime(checked_at))}.` : "";
}

/** "5 minutes ago", in the biggest unit that fits. */
function ago(moment: Date): string {
  const minutes = Math.round((Date.now() - moment.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  const words = new Intl.RelativeTimeFormat("en-US", { numeric: "always" });
  if (minutes < 60) return words.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 24 ? words.format(-hours, "hour") : words.format(-Math.round(hours / 24), "day");
}

interface ButtonProps {
  row: ConnectionState;
  busy: boolean;
  openGuide: (opening: Opening) => void;
  tryAgain: () => void;
}

/** The one thing to do next for a service that isn't connected, or who can do it. */
function ConnectButton({ row, busy, openGuide, tryAgain }: ButtonProps) {
  const { to } = CONNECTION_NAMES[row.key];
  const opening = openingFor(row);
  if (!needsPolicies(row) && (row.state === "connected" || row.state === "not_checked")) return null;
  if (row.state === "broken" && canCheck(row.key)) {
    return (
      <button className="btn" disabled={busy} onClick={tryAgain}>
        {busy ? "Checking…" : "Try again"}
      </button>
    );
  }
  if (!can("connect")) return <span className="set-about">Ask the owner to connect {to}.</span>;
  if (!opening) return null;
  if (needsPolicies(row) && !can("business")) {
    return <span className="set-about">Ask the owner to choose the policies.</span>;
  }
  const label = needsPolicies(row) ? "Choose policies" : row.state === "broken" ? `Fix ${to}` : `Connect ${to}`;
  return (
    <button className="btn" onClick={() => openGuide(opening)}>
      {label}
    </button>
  );
}

interface CardProps {
  row: ConnectionState;
  button: React.ReactNode;
  reload: () => void;
  openGuide: (opening: Opening) => void;
}

function ConnectionCard({ row, button, reload, openGuide }: CardProps) {
  const { name, what } = CONNECTION_NAMES[row.key];
  const guide = guideFor(row);
  const hasNoButton = row.state === "not_connected" && !openingFor(row);
  return (
    <section className={`card connection-card connection-card-${row.state}`} aria-label={name}>
      <div className="connections-head">
        <h3>{name}</h3>
        <span className="connection-state">
          <span aria-hidden="true">{SIGNS[row.state]}</span> {STATE_WORDS[row.state]}
        </span>
      </div>
      <p className="set-about">{what}</p>
      {row.account ? <p>{row.account}</p> : null}
      {hasNoButton ? <p className="set-about">This can&apos;t be connected yet.</p> : null}
      {row.from_settings && row.key !== "ebay" && row.key !== "bank" ? (
        <p className="set-about">Its key is in the settings of the computer CARDLOT runs on, and keeps working.</p>
      ) : null}
      {button}
      {row.key === "youtube" && row.unfinished && can("connect") ? <UnfinishedKey reload={reload} /> : null}
      {row.key === "ebay" && row.state === "not_connected" && mayFollow(PAYOUTS) ? (
        <p className="set-about">
          Don&apos;t want to connect? Your payout files work too.{" "}
          <button className="linkish" onClick={() => goTo(PAYOUTS)}>
            Open Payouts
          </button>
        </p>
      ) : null}
      {guide.ending && row.state !== "not_connected" && can("connect") ? (
        <ChangeConnection row={row} guide={guide} reload={reload} openGuide={openGuide} />
      ) : null}
    </section>
  );
}

const STATE_WORDS = {
  connected: "Connected",
  by_file: "By file",
  not_connected: "Not connected",
  not_checked: "Checking…",
  broken: "Needs you",
};

/** Someone stopped after the key. Only YouTube asks for more than a key, so this speaks of YouTube. */
function UnfinishedKey({ reload }: { reload: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <p className="set-about">Your key is saved, but the channel isn&apos;t yet.</p>
      <ErrorNote text={error} />
      <div className="guide-buttons">
        <button className="btn2" disabled={busy} onClick={() => void run(() => disconnect("youtube"), reload)}>
          Remove the key
        </button>
      </div>
    </>
  );
}

/** Another key, or none. */
function ChangeConnection({ row, guide, reload, openGuide }: Omit<CardProps, "button"> & { guide: Guide }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const { ending, name } = guide;
  if (asking && ending) {
    return (
      <div className="connection-ask" role="group" aria-label={`Disconnect ${name}?`}>
        <b>Disconnect {name}?</b>
        <p className="set-about">
          {ending.stops}.{" "}
          {ending.url ? (
            <>
              {ending.there}{" "}
              <a href={ending.url} target="_blank" rel="noreferrer">
                {ending.page}
              </a>
              .
            </>
          ) : null}
        </p>
        <ErrorNote text={error} />
        <div className="guide-buttons">
          <button className="btn2" onClick={() => setAsking(false)}>
            Keep it
          </button>
          <button className="btn" disabled={busy} onClick={() => void run(() => disconnect(row.key), reload)}>
            Disconnect
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="guide-buttons">
      <button className="btn2" onClick={() => openGuide({ guide, from: row.key === "ebay" ? 0 : undefined })}>
        {guide.change}
      </button>
      {row.key === "ebay" && !row.unfinished && can("business") ? (
        <button className="btn2" onClick={() => openGuide({ guide, from: POLICIES_STEP })}>
          Change the policies
        </button>
      ) : null}
      {row.from_settings && row.key !== "ebay" ? null : (
        <button className="btn2" onClick={() => setAsking(true)}>
          Disconnect
        </button>
      )}
    </div>
  );
}
