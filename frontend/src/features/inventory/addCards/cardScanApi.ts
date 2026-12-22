/** Card pictures and the server: reading a scan (POST /api/inventory/card-scans) and keeping the pictures. */

import { ApiError, postForm } from "../../../lib/apiClient";
import { savePhoto } from "../saboSeller/saboSellerApi";
import { applyReading, readingFailed, type CardEntry, type CardPictures, type CardReading } from "./cardEntryLogic";

/** Long enough to read the small print on the back, and small enough to send quickly. */
const LONGEST_SIDE_PIXELS = 2000;
const JPEG_QUALITY = 0.9;
/** A stack of cards arrives at once; the reader slows everyone down when asked about all of them together. */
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

async function readCardScan({ front, back }: CardPictures): Promise<CardReading> {
  const form = new FormData();
  form.append("front", await shrink(front), "front");
  if (back) form.append("back", await shrink(back), "back");
  return postForm<CardReading>("/api/inventory/card-scans", form);
}

/** A smaller copy for reading. The full picture is the one that is kept with the card. */
async function shrink(picture: File): Promise<Blob> {
  if (typeof createImageBitmap !== "function") return picture;
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(picture);
  } catch {
    return picture; // not a picture this browser knows: the server says so in plain words
  }
  const scale = Math.min(1, LONGEST_SIDE_PIXELS / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((done) => canvas.toBlob((small) => done(small ?? picture), "image/jpeg", JPEG_QUALITY));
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
