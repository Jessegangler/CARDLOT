/** What we learned about sending cards, on Performance › Fees and expenses. Where a rule is the post office's or eBay's
 * own, `from` says so. Checked 2026-12-22 against USPS DMM 101 (https://pe.usps.com/Text/DMM300/101.htm) and
 * https://www.ebay.com/help/selling/shipping-items/setting-shipping-options/ebay-standard-envelope?id=5308. */

export interface Lesson {
  title: string;
  why: string;
  from: "We learned" | "USPS rule" | "eBay rule";
}

export const MAILING_LESSONS: Lesson[] = [
  {
    title: "Claim a lost card on time",
    why: "For eBay standard envelope, wait 30 days after shipping, then file within 90 days of making the label.",
    from: "eBay rule",
  },
  {
    title: "Send single cards in a penny sleeve and a thin paper envelope",
    why: "Top loaders and bubble mailers made our mail too thick and stiff, and the sorting machines damaged cards.",
    from: "We learned",
  },
  {
    title: "Put our address on every envelope",
    why: "A card that can't be delivered then comes home. One that we had already counted as lost did.",
    from: "We learned",
  },
  {
    title: "Keep the envelope under ¼ inch thick, even all over, and easy to bend",
    why: "A thicker one no longer counts as a letter, and a stiff or lumpy one can't go through the machines.",
    from: "USPS rule",
  },
  {
    title: "Use an envelope from 3½ × 5 up to 6⅛ × 11½ inches",
    why: "Write the address along the long side. Plastic envelopes, clasps and strings cost extra.",
    from: "USPS rule",
  },
  {
    title: "Use eBay standard envelope for cards up to $20",
    why: "It has tracking and covers a lost card up to $20. The limit is 3 oz, with no more than 2 cards in top loaders.",
    from: "eBay rule",
  },
];
