/** eBay's own search for a card, in a new tab: the ones for sale now, and the sold ones. For a person to look at; it uses
 * nothing from eBay, so it works without eBay connected (#265). */
export function SeeOnEbay({ forSale, sold }: { forSale: string; sold: string }) {
  return (
    <>
      <a href={forSale} target="_blank" rel="noreferrer">
        See this card on eBay ↗
      </a>{" "}
      <a href={sold} target="_blank" rel="noreferrer">
        Sold ones ↗
      </a>
    </>
  );
}
