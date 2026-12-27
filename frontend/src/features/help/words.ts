// Bookkeeping words, each in one sentence with a card in it, for people who never kept books.

export const BOOK_WORDS = {
  post: "To post is to put something into your books for good, such as a purchase of cards you have checked.",
  draft: "A draft is saved but not in your books yet, such as a purchase of cards that someone still has to approve.",
  "debit and credit":
    "Every entry has two sides that are the same amount: the credit says where the money came from, the debit where it went. Buy a card for $20 in cash, and cash gets the credit and your inventory the debit.",
  reconcile:
    "To reconcile is to check your books against your bank statement, line by line, such as a deposit against the cards it paid for.",
  clearing:
    "Clearing is a parking place for money you still have to sort out, such as a deposit you can't yet link to the right card sales. It should be empty when you close a month.",
  "cost of goods": "The cost of goods is what the cards you sold had cost you, with their grading fees.",
  draw: "A draw is money an owner takes out of the business for themselves.",
  capital:
    "Capital is an owner's stake in the business. It grows when they put in their own money, such as to buy cards.",
} as const;

export type BookWord = keyof typeof BOOK_WORDS;
