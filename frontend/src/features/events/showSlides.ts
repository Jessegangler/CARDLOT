/** The cheery recap of a finished card show (#235): its slides, from the same figures as its stats page. They are worked out
 * each time it plays, so a sale that is corrected later shows right. A slide with nothing to say is left out. */

import { collectsSalesTax } from "../../lib/salesTax";
import { paymentName } from "../../lib/moneyAccounts";
import { serverTime } from "../../lib/serverTime";
import { BUY_PAYMENT_LABELS } from "../inventory/showMode/buyLogic";
import { dayLabel } from "../performance/dateRange";
import type { RecapSlide } from "../performance/recap/recapLogic";
import { money } from "../performance/salesLogic";
import type { ShowResults } from "./eventsApi";

const exact = (cents: number) => money(cents, true);
const count = (many: number, one: string) => `${many.toLocaleString("en-US")} ${many === 1 ? one : `${one}s`}`;

/** ``before`` is the show before this one, if there was one. */
export function buildShowRecap(made: ShowResults, before: ShowResults | null): RecapSlide[] {
  const slides = [
    openingSlide(made),
    ...(made.sales.count ? [cardsSlide(made), moneySlide(made), starSlide(made), bestHourSlide(made)] : [quietSlide()]),
    refundSlide(made),
    broughtSlide(made),
    costSlide(made),
    made.sales.count || made.trades.count ? profitSlide(made) : null,
    before ? comparedSlide(made, before) : null,
    finaleSlide(made),
  ];
  return slides.filter((slide) => slide !== null);
}

function openingSlide({ name, show_date, place }: ShowResults): RecapSlide {
  return {
    key: "opening",
    icon: "🎉",
    kicker: [dayLabel(show_date, true), place].filter(Boolean).join(" · "),
    headline: `${name} is a wrap!`,
    text: "Feet up. Here is how it went.",
    confetti: true,
  };
}

function quietSlide(): RecapSlide {
  return {
    key: "quiet",
    icon: "😌",
    kicker: "Cards sold",
    headline: "No sales this time",
    text: "It happens. The cards are still ours, ready for the next one.",
  };
}

function cardsSlide({ sales }: ShowResults): RecapSlide {
  const { cards, from_inventory, from_pile } = sales;
  const mixed = from_inventory > 0 && from_pile > 0;
  return {
    key: "cards",
    icon: "📦",
    kicker: "Cards sold",
    headline: count(cards, "card"),
    text: `${cards === 1 ? "It went" : "They went"} to ${count(sales.count, "buyer")}.`,
    figures: mixed
      ? [
          { label: "From the inventory", value: from_inventory.toLocaleString("en-US") },
          { label: "From the low-value pile", value: from_pile.toLocaleString("en-US") },
        ]
      : undefined,
  };
}

const taxIncluded = () => (collectsSalesTax() ? ", tax included" : "");

function moneySlide({ sales }: ShowResults): RecapSlide {
  return {
    key: "money",
    icon: "💰",
    kicker: sales.tax_cents ? "Sales, without the sales tax" : "Sales",
    headline: exact(sales.net_cents),
    text: sales.tax_cents
      ? `With ${exact(sales.tax_cents)} of sales tax, buyers paid us ${exact(sales.total_cents)}.`
      : "That is what buyers paid us.",
    figures: sales.paid.map((paid) => ({
      label: paymentName(paid.payment_method, BUY_PAYMENT_LABELS),
      value: exact(paid.cents),
    })),
  };
}

function starSlide({ best_sale }: ShowResults): RecapSlide | null {
  if (!best_sale) return null;
  const { description, price_cents, profit_cents } = best_sale;
  const profit = profit_cents > 0 ? ` and made ${exact(profit_cents)}` : "";
  return {
    key: "star",
    icon: "⭐",
    kicker: "Best sale",
    headline: description,
    text: `It sold for ${exact(price_cents)}${profit}. Take a bow!`,
  };
}

function bestHourSlide({ best_hour, sales }: ShowResults): RecapSlide | null {
  // With one sale, its hour beat nothing.
  if (!best_hour || sales.count < 2) return null;
  const hour = serverTime(best_hour.starts_at);
  const at = (time: Date) => time.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return {
    key: "bestHour",
    icon: "🔥",
    kicker: "Best hour",
    headline: `${at(hour)} to ${at(new Date(hour.getTime() + 60 * 60 * 1000))}`,
    text: `${count(best_hour.sales, "sale")} for ${exact(best_hour.total_cents)}${taxIncluded()}.`,
  };
}

function refundSlide({ refunds }: ShowResults): RecapSlide | null {
  if (!refunds) return null;
  return {
    key: "refunds",
    icon: "↩️",
    kicker: "Refunded since",
    headline: exact(refunds.total_cents),
    text: `${count(refunds.count, "sale")} had money go back. That leaves ${exact(refunds.left_cents)}${taxIncluded()}.`,
  };
}

function broughtSlide({ buys, trades, best_pickup }: ShowResults): RecapSlide | null {
  if (!buys.count && !trades.count) return null;
  const pickup = best_pickup ? `Best pickup: ${best_pickup.description}, for ${exact(best_pickup.cost_cents)}.` : "";
  return {
    key: "brought",
    icon: "🛍️",
    kicker: "Bought and traded",
    headline: `${count(buys.cards + trades.cards_in, "card")} came home`,
    text: pickup,
    figures: [
      ...(buys.count ? [{ label: `Paid for ${count(buys.cards, "card")}`, value: exact(buys.total_cents) }] : []),
      ...(trades.count ? [{ label: "Traded", value: `${trades.cards_out} out, ${trades.cards_in} in` }] : []),
    ],
  };
}

function costSlide({ table_fee }: ShowResults): RecapSlide | null {
  if (!table_fee) return null;
  return {
    key: "cost",
    icon: "🎟️",
    kicker: "What the show cost",
    headline: exact(table_fee.cents),
    text: "That was the table fee.",
  };
}

function profitSlide(made: ShowResults): RecapSlide {
  const { cards_without_cost, buys, trades, table_fee, refunds } = made;
  const profit = made.profit_cents - (table_fee?.cents ?? 0);
  const from = trades.count ? "Sales and trades" : "Sales";
  const notes = [
    table_fee
      ? `${from}, less what the cards cost and the table fee.`
      : `${from}, less what the cards cost, before the table fee.`,
    refunds ? "Refunds are taken off." : "",
    buys.count ? "What we bought is stock now, so it doesn't count against it." : "",
    cards_without_cost ? `${count(cards_without_cost, "card")} without a known cost aren't in it.` : "",
    profit < 0 ? "Not every show pays for itself. The next one starts at zero." : "",
  ];
  return {
    key: "profit",
    icon: profit > 0 ? "🏆" : "🌱",
    kicker: "Profit",
    headline: exact(profit),
    text: notes.filter(Boolean).join(" "),
    confetti: profit > 0,
  };
}

function comparedSlide(made: ShowResults, before: ShowResults): RecapSlide {
  const better = made.sales.net_cents > before.sales.net_cents;
  const difference = made.sales.net_cents - before.sales.net_cents;
  return {
    key: "compared",
    icon: "📈",
    kicker: `Next to ${before.name}`,
    headline: better ? `${exact(difference)} more in sales!` : "Every show is different",
    text: better ? "Onwards and upwards." : "Some halls are busy, some are quiet. Both teach us something.",
    figures: [made, before].map((show) => ({
      label: `${show.name}, ${dayLabel(show.show_date)}`,
      value: exact(show.sales.net_cents),
    })),
  };
}

function finaleSlide({ name, people }: ShowResults): RecapSlide {
  return {
    key: "finale",
    icon: "👏",
    kicker: name,
    headline: "Nice work, team",
    text: `${people ? `We did business with ${people === 1 ? "1 person" : `${people} people`}. ` : ""}On to the next one!`,
    confetti: true,
  };
}
