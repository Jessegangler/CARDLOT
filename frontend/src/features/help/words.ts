// Bookkeeping words, each in one sentence with a card in it, for people who never kept books.

export const BOOK_WORDS = {
  post: "To post is to put something into your books for good, such as a purchase of cards you have checked.",
  draft: "A draft is saved but not in your books yet, such as a purchase of cards that someone still has to approve.",
  reconcile:
    "To reconcile is to check your books against your bank statement, line by line, such as a deposit against the cards it paid for.",
  clearing:
    "A clearing account holds money that is on its way, such as sales a marketplace hasn't paid out to you yet. Once it has, the account is back at zero.",
  "cost of goods": "The cost of goods is what the cards you sold had cost you, with their grading fees.",
  draw: "A draw is money an owner takes out of the business for themselves.",
  capital:
    "Capital is an owner's stake in the business. It grows when they put in their own money, such as to buy cards.",
} as const;

export type BookWord = keyof typeof BOOK_WORDS;
