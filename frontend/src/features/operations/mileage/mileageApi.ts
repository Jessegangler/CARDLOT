/** The Mileage log's legs on the server, shared by all partners (backend routes/mileage.py, #76). */

import { deleteJson, getJson, postJson } from "../../../lib/apiClient";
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

/** The drives to and from a card show (#237), also the ones logged by hand. */
export async function loadShowLegs(showId: number): Promise<Leg[]> {
  return (await getJson<ServerLeg[]>(`/api/mileage/shows/${showId}/legs`)).map(fromServer);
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
