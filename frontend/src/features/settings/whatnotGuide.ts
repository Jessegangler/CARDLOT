// The steps to connect Whatnot, for someone who has never done it (#440). From the guide of #460 and Whatnot's own page:
// https://developers.whatnot.com/getting-started/authentication

import type { Guide } from "./ConnectionGuide";
import { saveWhatnotKey } from "./connectionsApi";

const KEYS_PAGE = "https://www.whatnot.com/dashboard/developer?tab=tokens";
const ONLY_THE_OWNER =
  "Can't open the page, or no button there? Only the owner of the Whatnot account can make a key. Ask them to do these steps.";

export const WHATNOT_GUIDE: Guide = {
  id: "whatnot",
  service: "whatnot",
  name: "Whatnot",
  can: "CARDLOT reads how many people saw and watched your shows. It never changes a show, an order or a payout.",
  need: ["A computer.", "The sign-in of the person who owns the Whatnot seller account."],
  time: "It takes about 5 minutes. Nobody has to approve you, and it's free.",
  done: () => "CARDLOT just reached your shows. Their figures are on Home and Performance now.",
  change: "Use a new key",
  ending: {
    stops: "The viewers and impressions of your shows go from Home and Performance, and CARDLOT removes the saved key",
    there: "To end the key at Whatnot too, delete it under",
    page: "Personal access tokens",
    url: KEYS_PAGE,
  },
  steps: [
    {
      title: "Start a new key at Whatnot",
      text: "Sign in as the owner of the account, and press “Generate new token”. “Personal access token” is Whatnot's name for the key CARDLOT needs. A form opens.",
      open: { label: "Open “Personal access tokens”", url: KEYS_PAGE },
      picture: { page: "Personal access tokens", rows: ["Your tokens"], button: "Generate new token" },
      stuck: [ONLY_THE_OWNER],
    },
    {
      title: "Give it a name and an end date",
      text: "Type any name you haven't used there, such as “CARDLOT”. Under “Expiration”, pick how long it works. On that day it stops, CARDLOT tells you, and you make a new one.",
      picture: { page: "Generate new token", rows: ["Name"], button: "Expiration" },
      stuck: ["Whatnot doesn't take the name? You have a key with that name already. Add the month to it."],
    },
    {
      title: "Let the key read, and nothing else",
      text: "Under “Permissions”, tick only “read:shows” and “read:reports”. Leave everything that begins with “write” empty. Then make the key.",
      picture: { page: "Permissions", rows: ["☑ read:shows", "☐ write:…"], button: "☑ read:reports" },
      stuck: [
        "Is one of the two missing in the list? Then the key can't be used for this. Stop here: nothing is connected.",
        "Ticked something else by mistake? Open the key at Whatnot, press “Edit”, and take it off.",
      ],
    },
    {
      title: "Bring the key here",
      text: "Whatnot shows the key only once, so copy it before you close its page. Paste it here. CARDLOT tries it right away.",
      picture: { page: "Your new token", rows: ["wn_pat_tk_…"], button: "Copy" },
      box: {
        label: "Whatnot key",
        example: "wn_pat_tk_…",
        button: "Connect",
        works: "The key works.",
        send: saveWhatnotKey,
      },
      stuck: [
        "Closed Whatnot's page already? Open the key there and press “Regenerate”. It shows a new one, and the old one stops.",
        "Keep the key to yourself. CARDLOT never shows it again once it's saved.",
      ],
    },
  ],
};
