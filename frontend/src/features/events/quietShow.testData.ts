/** The results of a show where nothing was sold, bought or traded, for tests. */

import type { ShowResults } from "./eventsApi";

export const quietShow: ShowResults = {
  show_id: 2,
  name: "TEST Novi show",
  show_date: "2026-12-20",
  place: "",
  people: 0,
  sales: {
    count: 0,
    cards: 0,
    from_inventory: 0,
    from_pile: 0,
    total_cents: 0,
    tax_cents: 0,
    net_cents: 0,
    paid: [],
  },
  buys: { count: 0, cards: 0, total_cents: 0, paid: [] },
  trades: {
    count: 0,
    cards_out: 0,
    cards_in: 0,
    even: 0,
    they_paid: 0,
    we_paid: 0,
    cash_in_cents: 0,
    cash_out_cents: 0,
    value_out_cents: 0,
    tax_cents: 0,
  },
  profit_cents: 0,
  cards_without_cost: 0,
  best_sale: null,
  best_pickup: null,
  best_hour: null,
  cash: { start_cents: 0, expected_cents: 0, counted_cents: 0, difference_cents: 0 },
  waiting_entries: 0,
  money_to_arrive: [],
  can_open_again: false,
  previous_show_id: null,
};
