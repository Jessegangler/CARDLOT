// The help guides for Sabo's selling tabs. guides.ts says how a guide is written.

import { canSellOnEbay } from "../../lib/whoIsIn";
import type { HelpGuide } from "./guides";

export const SABO_GUIDES: HelpGuide[] = [
  {
    key: "sat-too-long",
    title: "Deal with cards that haven't sold",
    pages: ["sabo/sell"],
    alsoFoundBy: "sat too long old slow unsold season price sabo",
    steps: [
      {
        text: "Open **Sabo** and choose **Sell on eBay**. If you don't use eBay, the tab is called **Sat too long**.",
      },
      {
        text: "Under **Sat too long**, choose **Show the cards** beside a purchase. Each card says how long you've had it and what Sabo suggests.",
        picture: { page: "Sat too long", rows: ["Each sport's season"], button: "Show the cards" },
      },
      {
        text: "To act on them, choose **Open in Inventory**, if it is there for you. Change prices, add them to a show or list them from there.",
      },
      {
        text: "Is a season wrong? Choose **Each sport's season**. If you may change it, correct the day and choose **Save**.",
      },
    ],
    after: "Sabo only suggests. Nothing changes until you change it.",
  },
  {
    key: "list-on-ebay",
    title: "List cards on eBay with Sabo",
    pages: ["sabo/sell"],
    offered: canSellOnEbay,
    alsoFoundBy:
      "sell on ebay list listing photo price condition shipping connect auction offer bid reserve quantity several bulk fee lot bundle variation pick",
    before:
      "Start with cards that are on Hold and assigned to eBay. A card you list here goes up for sale on eBay, so check it first.",
    steps: [
      {
        text: "Open **Sabo › Sell on eBay** and go down to **Sabo's eBay seller assistant**. Is eBay not connected yet? Follow the steps in the box there, or ask the approver.",
      },
      {
        text: "Look through the cards, or change the **Filters**. Then choose the **Check** button, which says how many cards it looks at.",
      },
      {
        text: "For each card, read Sabo's advice and look at the preview. Add its photos and anything it says is missing.",
      },
      {
        text: "Under **How do you want to sell it?**, keep **Fixed price** or choose **Auction**. Tick **Accept offers** if buyers may offer less. Fill in **When it starts** only when it should go up later.",
      },
      {
        text: "Check the **Price**, and the **Condition** if it asks. Then choose **List it for** and the price. For several of the same card, say how many go up. To list many cards with one click, tick **together with others** on each card you checked, then choose **List the ticked cards** at the bottom. For a lot, or a listing where buyers pick their card, choose **Sell several cards in one listing** above the cards.",
        picture: { page: "Sabo's eBay seller assistant", rows: ["Condition", "Price"], button: "List it for $12.00" },
      },
    ],
    after:
      "Would you rather list on eBay's own site? Choose **List it on eBay's own site instead**, and follow what it says there.",
  },
  {
    key: "closing-soon",
    title: "Buy in an eBay auction",
    pages: ["sabo/deals"],
    needs: "buy",
    alsoFoundBy: "closing soon auction bid deal finder alert",
    before:
      "**Closing soon** is still to be built. CARDLOT doesn't find auctions or send alerts for them yet, and it never bids.",
    steps: [
      { text: "Look for auctions on eBay yourself." },
      {
        text: "Before you bid, you can open **Sabo › Buy check** and type the card and the price.",
        picture: { page: "Buy check", rows: ["Card", "They ask"], button: "Check" },
      },
      { text: "Bid on eBay. If you win, open **Inventory › Inventory database** and add the card you bought." },
    ],
  },
  {
    key: "list-on-whatnot",
    title: "Mark cards you listed on Whatnot",
    pages: ["sabo/wn"],
    needs: "bulk_change",
    alsoFoundBy: "whatnot list listing assigned listed status",
    before: "CARDLOT can't list on Whatnot yet. List the cards in the Whatnot app, then say so here.",
    steps: [
      { text: "Open **Inventory › Inventory database** and tick the cards you listed." },
      {
        text: "Choose **Change selected (E)**.",
        picture: { page: "Inventory", rows: ["2 selected"], button: "Change selected (E)" },
      },
      { text: "Under **Assigned to**, type **Whatnot**. Under **Status**, pick **Listed**." },
      { text: "Choose **Check**, read what will change, and choose the **Save** button." },
    ],
    after:
      "Selling live in a stream? Plan it under **Events › Whatnot streams** too. The guide for a Whatnot stream says how.",
  },
];
