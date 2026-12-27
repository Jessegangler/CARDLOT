/** The Mileage log's legs on the server, shared by all partners (backend routes/mileage.py, #76). */

import { deleteJson, downloadFile, getJson, postJson, putJson } from "../../../lib/apiClient";
import type { PartnerName } from "../../inventory/purchase/purchaseLogic";
import { milesLabel, type Leg } from "./mileageLogic";

const LEGS = "/api/mileage/legs";

interface ServerLeg {
  id: number;
  trip_date: string;
  driver: PartnerName;
  category: string;
  event: string;
  from_place: string;
  to_place: string;
  miles: string;
  miles_source: string;
  parking_cents: number;
  tolls_cents: number;
  purpose: string;
  show_key: string;
  entry_id: number | null;
}

function fromServer(leg: ServerLeg): Leg {
  return {
    id: String(leg.id),
    date: leg.trip_date,
    driver: leg.driver,
    category: leg.category,
    event: leg.event,
    from: leg.from_place,
    to: leg.to_place,
    tenths: Math.round(Number(leg.miles) * 10),
    milesSource: leg.miles_source,
    parkingCents: leg.parking_cents,
    tollsCents: leg.tolls_cents,
    purpose: leg.purpose,
    postedEntryId: leg.entry_id,
  };
}

export async function loadLegs(year: string): Promise<Leg[]> {
  return (await getJson<ServerLeg[]>(`${LEGS}?year=${year}`)).map(fromServer);
}

/** The calendar year's log as a file, the same one the year-end package has (#585). */
export function downloadLog(year: string): Promise<void> {
  return downloadFile(`${LEGS}/file?year=${year}`, `mileage-log-${year}.csv`);
}

/** The drives to and from a card show (#237), also the ones logged by hand. */
export async function loadShowLegs(showId: number): Promise<Leg[]> {
  return (await getJson<ServerLeg[]>(`/api/mileage/shows/${showId}/legs`)).map(fromServer);
}

/** A finished card show nobody logged a drive for yet. */
export interface ShowWithoutDrive {
  id: number;
  name: string;
  show_date: string;
  place: string;
}

export function loadShowsWithoutDrive(): Promise<ShowWithoutDrive[]> {
  return getJson<ShowWithoutDrive[]>("/api/mileage/shows-without-drive");
}

/** Nobody is reminded any more, or with false everyone is again. */
export function sayNoDrive(showId: number, noDrive: boolean): Promise<unknown> {
  return putJson(`/api/mileage/shows/${showId}/no-drive`, { no_drive: noDrive });
}

/** All of them or none. One that was saved before is skipped. */
export function logDrive(showId: number, legs: Leg[]): Promise<unknown> {
  return postJson(`/api/mileage/shows/${showId}/legs`, legs.map(toServer));
}

function toServer(leg: Leg) {
  return {
    trip_date: leg.date,
    driver: leg.driver,
    category: leg.category,
    event: leg.event,
    from_place: leg.from,
    to_place: leg.to,
    miles: milesLabel(leg.tenths),
    miles_source: leg.milesSource,
    parking_cents: leg.parkingCents,
    tolls_cents: leg.tollsCents,
    purpose: leg.purpose,
    entry_id: leg.postedEntryId,
  };
}

export async function addLeg(leg: Leg): Promise<Leg> {
  return fromServer(await postJson<ServerLeg>(LEGS, toServer(leg)));
}

export function deleteLeg(id: string): Promise<unknown> {
  return deleteJson(`${LEGS}/${id}`);
}
