/** Card pictures and the server: reading a scan (POST /api/inventory/card-scans) and keeping the pictures. */

import { ApiError, postForm } from "../../../lib/apiClient";
import { savePhoto } from "../saboSeller/saboSellerApi";
import { applyReading, readingFailed, type CardEntry, type CardPictures, type CardReading } from "./cardEntryLogic";

/** A stack of cards can arrive at once. */
const MOST_READS_AT_ONCE = 4;

let reading = 0;
const waiting: (() => void)[] = [];

/** Reads the card's pictures and hands `change` what to do with its entry once the answer is in. */
export async function readIntoEntry(
  pictures: CardPictures,
  change: (update: (entry: CardEntry) => CardEntry) => void,
): Promise<void> {
  if (reading >= MOST_READS_AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  reading += 1;
  try {
    const answer = await readCardScan(pictures);
    change((entry) => applyReading(entry, pictures, answer));
  } catch (error) {
    const reason = error instanceof ApiError ? error.message : "The scan could not be read.";
    change((entry) => readingFailed(entry, pictures, reason));
  } finally {
    reading -= 1;
    waiting.shift()?.();
  }
}

/** Null while no card reader is connected to the server (backend/cardlot/card_reader.py). */
async function readCardScan({ front, back }: CardPictures): Promise<CardReading | null> {
  const form = new FormData();
  form.append("front", front);
  if (back) form.append("back", back);
  return postForm<CardReading | null>("/api/inventory/card-scans", form);
}

/**
 * Keeps the pictures with the cards the purchase made, which come back in the order they were sent. The purchase is
 * already saved, so a picture that fails is reported instead of thrown.
 */
export async function savePictures(entries: CardEntry[], cards: { id: number; serial: string }[]): Promise<string[]> {
  const problems: string[] = [];
  for (const [index, card] of cards.entries()) {
    for (const side of ["front", "back"] as const) {
      const picture = entries[index]?.[side];
      if (!picture) continue;
      try {
        await savePhoto(card.id, side, picture);
      } catch (error) {
        const reason = error instanceof ApiError ? error.message : "it did not upload.";
        problems.push(`The ${side} picture of ${card.serial} did not save: ${reason}`);
      }
    }
  }
  return problems;
}
