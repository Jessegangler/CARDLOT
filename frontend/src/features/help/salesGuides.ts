// The help guides for Performance and the calendar. guides.ts says how a guide is written.

import type { HelpGuide } from "./guides";

export const SALES_GUIDES: HelpGuide[] = [
  {
    key: "how-sales-are-going",
    title: "See how your sales are going",
    pages: [
      "performance/overview",
      "performance/profit",
      "performance/best",
      "performance/fees",
      "performance/channels",
      "performance/lots",
      "performance/marketing",
    ],
    alsoFoundBy: "performance chart profit margin fees best sport player channel lot loss figures numbers",
    before: "Every figure comes from the cards, sales and costs you entered. Looking around here changes nothing.",
    steps: [
      {
        text: "Open **Performance**. Choose the button with the dates, and pick a period, a quarter, or **Exact dates**.",
        picture: { page: "Performance", rows: ["Last 30 days", "This month"], button: "Show these dates" },
      },
      {
        text: "On **Overview**, choose a box such as **Net profit** to see it in the chart. **Why?** in its corner says what moved it since the period before.",
      },
      {
        text: "Want to know which sales made or lost money? Open **Sales and profit**, and look under **Best sales** and **Sold at a loss**. Choose a bar to see only its sales, and **Show everything** to go back.",
      },
      {
        text: "**What sells best** compares players, teams, sports and brands. **Channels** compares the places you sell. **Lots and collections** shows which lots paid off.",
      },
    ],
    after:
      "**Net profit** on these pages is after what the cards cost, fees and shipping. The costs of running the business aren't taken out of it. If something is missing for a figure, the page says what.",
  },
  {
    key: "what-we-kept",
    title: "See what was left after every cost",
    pages: ["performance/kept", "performance/owners"],
    alsoFoundBy: "profit owner share take out pay out draw tax estimate hours usual month",
    before: "The same profit as in your books. A cost that isn't posted yet isn't in it.",
    steps: [
      {
        text: "Open **Performance › What we kept**, and go to the month with **‹** and **›**. It starts with what you sold and takes off each kind of cost, down to **What we kept**.",
        picture: {
          page: "What we kept",
          rows: ["We sold", "What those cards cost", "Running the business"],
          button: "What we kept",
        },
      },
      {
        text: "Look at **Usual month** too. It spreads the running costs evenly, so that one big bill doesn't make a month look bad.",
      },
      {
        text: "Is **What each owner gets** in the menu? It shows each owner's share, what they already took out, and **Still theirs in the business**.",
      },
      {
        text: "Before an owner takes money out, look there at **Could be paid out today**. Type an amount and choose **Try it** to see who would get what. Nothing is booked.",
      },
    ],
    after:
      "The income tax on that page is only an estimate at the rate you typed. Ask your accountant for the real one.",
  },
  {
    key: "goals",
    title: "Set a goal and follow it",
    pages: ["performance/goals"],
    needs: "goals",
    alsoFoundBy: "target recap wrap month quarter year sales profit cards sold",
    steps: [
      { text: "Open **Performance › Goals**, and pick **Month**, **Quarter** or **Year**." },
      {
        text: "Type the goal under **Sales**, **Net profit** or **Cards sold**, and choose **Save goal**. You don't need all three. The **Also track** buttons add others, such as days to sell or profit margin.",
        picture: { page: "Goals", rows: ["Sales this month", "$ a month"], button: "Save goal" },
      },
      { text: "Come back any time. The bar shows how far you are, and what is still to go." },
      {
        text: "To show a goal to some roles only, open **Settings › My business › Goals** and pick the roles under it. People who may change goals still see every goal.",
      },
      { text: "Don't want a goal any more? Empty its box and choose **Remove goal**." },
    ],
    after:
      "When a month, quarter or year is over, its recap is under **Recaps** on the same page. Earlier periods keep the goal they had.",
  },
  {
    key: "calendar",
    title: "Put something on the calendar",
    pages: ["calendar"],
    needs: "team",
    alsoFoundBy: "event date reminder repeat deadline meeting renewal bell schedule",
    steps: [
      {
        text: "Open **Calendar**, choose the day, and choose **+ Add event**.",
        picture: { page: "Calendar", rows: ["Nothing on this day."], button: "+ Add event" },
      },
      {
        text: "Type its name and pick a **Type**. Fill in **Starts** and **Ends** like 7:00 PM, or tick **All day**.",
      },
      {
        text: "Does it come back? Pick how often under **Repeats**, and when it ends under **Stops repeating**.",
      },
      {
        text: "To be told in time, choose **+ Add a reminder**. Pick when, and for whom. It comes under the bell in CARDLOT.",
      },
      { text: "Choose **Save event**." },
    ],
    after:
      "To change it later, choose its day and then **Edit**. **Delete series** takes an event that repeats off every day, also the past ones. Shows you plan in Events are on the calendar by themselves.",
  },
];
