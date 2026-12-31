// The help guides for Inventory's dashboard, analytics, lots and sales. guides.ts says how a guide is written.

import type { HelpGuide } from "./guides";

export const INVENTORY_GUIDES: HelpGuide[] = [
  {
    key: "inventory-at-a-glance",
    title: "See your stock at a glance",
    pages: ["inventory/dash"],
    alsoFoundBy: "inventory dashboard stock cards listed age sport attention recently added",
    steps: [
      {
        text: "Open **Inventory › Dashboard**. The boxes at the top count the cards you have, the ones listed and what sold.",
      },
      {
        text: "Look under **Needs attention**. Choose a line to go to the page where you can do something about it.",
        picture: {
          page: "Inventory dashboard",
          rows: ["Cards in stock", "Stock by age"],
          button: "On Hold with no Assigned to",
        },
      },
      {
        text: "**Stock by age** shows how long your cards have been waiting. Under **Recently added**, choose a card to open it.",
      },
    ],
    after: "Looking here changes nothing. The figures come from the cards and sales you entered.",
  },
  {
    key: "inventory-analytics",
    title: "See where your money is tied up in cards",
    pages: ["inventory/an"],
    alsoFoundBy: "analytics cost in stock old slow price paid days to sell hold lost filters",
    steps: [
      {
        text: "Open **Inventory › Inventory analytics**. The boxes at the top show what your stock cost, how much of it is listed, and how old it is.",
      },
      {
        text: "To look at only some cards, such as one sport, choose **Filters**. **Clear all** shows everything again.",
        picture: { page: "Inventory analytics", rows: ["Cost in stock", "Average age"], button: "Filters" },
      },
      {
        text: "Look at **Where the money is, by lot** and **How long it has been sitting**. **Did they pay off?** opens the lot tracker.",
      },
      {
        text: "**What we pay, and what it does** compares cheap and expensive cards: how many sold, how fast and for what profit.",
      },
      {
        text: "Under **Most money on Hold, not for sale yet**, choose a card to open it. Listing those first frees up the most money.",
      },
    ],
    after:
      "**What is filled in, for the cards in stock** and **What needs more information** say what is missing for better figures.",
  },
  {
    key: "lot-tracker",
    title: "See whether a lot has paid off",
    pages: ["inventory/lots"],
    alsoFoundBy: "lot tracker collection payback money back recover compare split rename join",
    before:
      "A lot is the cards you got in one purchase, or gave the same lot name. Money back is what its sold cards brought in, after fees.",
    steps: [
      {
        text: "Open **Inventory › Lot tracker**. Under **Did each lot pay off?**, compare **Cost**, **Money back** and **To recover**.",
      },
      {
        text: "Click a lot to highlight it, then choose **Open these cards**. Highlight two or more and choose **Compare lots** to see them side by side.",
        picture: { page: "Lot tracker", rows: ["Lots paid back", "Did each lot pay off?"], button: "Open these cards" },
      },
      {
        text: "Is a lot wrong? With one highlighted, choose **Split it** or **Rename it**. With two, choose **Join them into one**. You may need permission for this.",
      },
    ],
    after: "Splitting, renaming and joining book nothing, and each can be undone lower on the same page.",
  },
  {
    key: "cards-sold",
    title: "Look up what you sold",
    pages: ["inventory/sales"],
    alsoFoundBy: "sales sold history channel profit fees export csv excel dates",
    steps: [
      {
        text: "Open **Inventory › Sales**. It starts with this year. Choose the button with the dates to look at other ones.",
      },
      {
        text: "Search for a card, or choose a tab to see one place you sell. The figures at the top count only the sales shown.",
      },
      {
        text: "Choose a figure or a column heading to sort by it. Choose a sale to open its card.",
        picture: { page: "Sales", rows: ["Cards sold", "Sales", "Profit"], button: "Card title" },
      },
      { text: "Want the list in Excel or Google Sheets? Choose **Export CSV**, if it is there for you." },
    ],
    after:
      "A profit marked **before fees** doesn't have its fees yet. A sale that is missing may be outside the dates: **Look in all dates** shows when nothing is found.",
  },
];
