// The steps to connect YouTube, for someone who has never done it (#440). From the guide of #460; the links are Google's
// own pages.

import type { Guide, Step } from "./ConnectionGuide";
import { saveYouTubeChannel, saveYouTubeKey } from "./connectionsApi";

const WRONG_ACCOUNT =
  "Google says you have no access? Look at the round picture at the top right of its page, and switch to the Google account you use for the business.";
const WRONG_PROJECT = "Something missing that you made before? Check that the same project is picked at the top left.";

const WHICH_CHANNEL: Step = {
  title: "Which channel is yours?",
  text: "Enter the channel's name, the part that begins with @. You can paste the address of the channel's page too.",
  open: { label: "See your channel's name", url: "https://www.youtube.com/handle" },
  picture: { page: "YouTube", rows: ["Example Card Shop"], button: "@ExampleCardShop" },
  box: {
    label: "Channel name",
    example: "@ExampleCardShop",
    button: "Connect",
    works: "Found it.",
    send: saveYouTubeChannel,
  },
  stuck: ["The big title on the channel's page can be different. Use the smaller name with the @ in front."],
};

export const YOUTUBE_GUIDE: Guide = {
  id: "youtube",
  service: "youtube",
  name: "YouTube",
  can: "CARDLOT can read your channel's views and subscribers, which anyone can see. It can't post, change or delete anything.",
  need: ["A Google account. Any one will do.", "The name of your channel, the part that begins with @."],
  time: "It takes about 6 minutes. Nobody has to approve you, and it's free.",
  done: (row) => `CARDLOT just read the figures of ${row.account}. They are on Home and Performance now.`,
  change: "Change the key or channel",
  ending: {
    stops: "The views and subscribers go from Home and Performance, and CARDLOT removes the saved key",
    there: "To end the key at Google too, delete it under",
    page: "Credentials",
    url: "https://console.cloud.google.com/apis/credentials",
  },
  steps: [
    {
      title: "Make a project at Google",
      text: "A project is a folder at Google that holds the key. Type any name, such as “Shop video figures”, and press “Create”. Do you have one already? Then go on.",
      open: { label: "Open “New Project”", url: "https://console.cloud.google.com/projectcreate" },
      picture: { page: "New Project", rows: ["Project name", "Location"], button: "Create" },
      stuck: [WRONG_ACCOUNT, "Google may first ask you to agree to its terms. Tick the box and go on."],
    },
    {
      title: "Turn on YouTube for the project",
      text: "Check that your project is picked at the top left. Then press “Enable”. Do you see “Manage” there? Then it's on already.",
      open: {
        label: "Open “YouTube Data API v3”",
        url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
      },
      picture: { page: "YouTube Data API v3", rows: ["Google Enterprise API"], button: "Enable" },
      stuck: [WRONG_PROJECT, WRONG_ACCOUNT],
    },
    {
      title: "Start a new key",
      text: "Press “Create credentials” at the top, and pick “API key” from the list. That is Google's name for the key CARDLOT needs. A form opens.",
      open: { label: "Open “Credentials”", url: "https://console.cloud.google.com/apis/credentials" },
      picture: { page: "Credentials", rows: ["+ Create credentials"], button: "API key" },
      stuck: ["Pick “API key”, not “OAuth client ID” or “Service account”.", WRONG_PROJECT],
    },
    {
      title: "Let the key read YouTube, and nothing else",
      text: "In that form, choose “Restrict key” under “API restrictions”. Tick only “YouTube Data API v3”. Then press “Create”.",
      picture: { page: "Create API key", rows: ["Restrict key", "☑ YouTube Data API v3"], button: "Create" },
      stuck: [
        "Is “YouTube Data API v3” not in the list? Go back to step 2 and turn it on, then open the form again.",
        "Leave “Application restrictions” on “None”, or the key won't work in CARDLOT.",
      ],
    },
    {
      title: "Bring the key here",
      text: "Google now shows your key. Press the copy button beside it, and paste it here. CARDLOT tries it right away.",
      picture: { page: "API key created", rows: ["Your API key"], button: "Copy" },
      box: {
        label: "YouTube key",
        example: "AIzaSy…",
        button: "Check the key",
        works: "The key works.",
        send: saveYouTubeKey,
      },
      stuck: [
        "Closed Google's page? Open “Credentials” again and press “Show key” beside your key.",
        "Keep the key to yourself. CARDLOT never shows it again once it's saved.",
      ],
    },
    WHICH_CHANNEL,
  ],
};

/** Where CARDLOT has a key of its own at YouTube, a business only says which channel is theirs (#463). */
export const YOUTUBE_CHANNEL_GUIDE: Guide = {
  ...YOUTUBE_GUIDE,
  id: "youtube_channel",
  need: ["The name of your channel, the part that begins with @."],
  time: "It takes a minute.",
  change: "Change the channel",
  ending: { stops: "The views and subscribers go from Home and Performance" },
  steps: [WHICH_CHANNEL],
};
