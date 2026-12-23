// The listing as a buyer will read it on eBay, before it goes live (#228): what is missing on top, then the photos,
// title, price, condition or grade, details and shipping. Only shows; the form around it holds the price box and
// the one button.

import type { ReactNode } from "react";
import { formatCents } from "../purchase/purchaseLogic";
import type { ListingPreview as Preview } from "./saboSellerApi";

interface ListingPreviewProps {
  serial: string;
  preview: Preview | null;
  error: string;
  /** The price in the box, or null while it isn't a price. */
  priceCents: number | null;
  /** The ungraded card's condition as picked in the form, in words. */
  conditionLabel: string;
  /** The front and back photo slots, front first, so a bad photo can be replaced right here. */
  photos: ReactNode;
}

export function ListingPreview({ serial, preview, error, priceCents, conditionLabel, photos }: ListingPreviewProps) {
  if (!preview) {
    return (
      <section className="saboSeller-preview" aria-label={`eBay listing of ${serial}`}>
        {error ? <p role="alert">{error}</p> : <p className="saboSeller-block">Getting the listing ready…</p>}
      </section>
    );
  }
  const details = Object.entries(preview.details);
  return (
    <section className="saboSeller-preview" aria-label={`eBay listing of ${serial}`}>
      {preview.missing.length ? (
        <div className="saboSeller-missing">
          <b>Before it can go on eBay:</b>
          <ul>
            {preview.missing.map((thing) => (
              <li key={thing}>{thing}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="saboSeller-preview-photos">
        {photos}
        {preview.photos.length === 1 && preview.photos[0] === "front" ? (
          <span className="saboSeller-block">Only a front photo. Click + back to add one.</span>
        ) : null}
      </div>
      <h4 className="saboSeller-preview-title">{preview.title}</h4>
      {preview.title_was_cut ? <p className="saboSeller-block">Cut to eBay's 80 characters, at a word.</p> : null}
      <dl className="saboSeller-preview-facts">
        <dt>Price</dt>
        <dd>{priceCents === null ? "—" : formatCents(priceCents)}</dd>
        <dt>{preview.graded ? "Grade" : "Condition"}</dt>
        <dd>{preview.graded ? gradeLabel(preview) : conditionLabel}</dd>
        {details.map(([name, value]) => (
          <DetailRow key={name} name={name} value={value} />
        ))}
        <dt>Shipping</dt>
        <dd>Our usual eBay shipping policy, from eBay set-up.</dd>
      </dl>
    </section>
  );
}

function DetailRow({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </>
  );
}

function gradeLabel(preview: Preview): string {
  const grade = `${preview.grader} ${preview.grade}`.trim();
  return preview.cert_number ? `${grade}, cert ${preview.cert_number}` : grade;
}
