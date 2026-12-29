import type { ManualGuides } from "./manual-guide-types";

export const WRITING_INSTRUMENT_GUIDES = {
  "instrument-room": {
    title: "Ask the room from inside the sentence",
    summary:
      "Morgan has a revision on the bench and can't tell if it's better. Instead of leaving the sentence, invite an editor to it.",
    note: "Actual app screenshots with a fictional manuscript and explicitly simulated model responses. They demonstrate the interaction and attribution, not live Jev selection or the quality of a generated critique. The first screenshot was taken with the earlier Sentence bench, before it became Compare a revision.",
    steps: [
      {
        title: "Ask without leaving the bench",
        instruction:
          "Compare a revision and each Threads pair carry an Ask the room button. Your judgement model reads the passage, the unapplied wording and the tool's question, then picks the editor most likely to help. It may pick nobody, which is an answer too. You can also name an editor yourself. The original passage and the proposal travel as separate context, so the editor knows which is which.",
        image: "/assets/manual/instrument-room-invitation-v1.webp",
        alt: "The real Sentence bench beside a fictional manuscript, showing its working wording and the Ask the room invitation before an editor is selected.",
        width: 1440,
        height: 900,
      },
      {
        title: "Carry on with a familiar face",
        instruction:
          "The reply arrives in Marginalia with the editor's portrait, name and role above it. Passage and invitation details shows the saved source, the proposal and the record of how the editor was chosen. The selection score describes the model's confidence in its choice of editor; it says nothing about your writing. Nothing in the manuscript changes until you change it.",
        image: "/assets/manual/instrument-room-reply-v1.webp",
        alt: "An anchored Marginalia conversation with the selected editor's portrait and name above a reply clearly marked as a browser transport fixture, beside unchanged manuscript text.",
        width: 1440,
        height: 900,
      },
    ],
  },
  "copy-desk": {
    title: "Put right what is wrong, and weigh the rest",
    summary:
      "Morgan has read this page too often to see it any more. The copy desk reads it cold.",
    note: "Actual app screenshots with a short fictional page that was given its mistakes on purpose. It was read in the browser by Twyne's own corrector; no model was asked.",
    steps: [
      {
        title: "A slip beside the line",
        instruction:
          "Press an underlined word, or F7 for the next one. The slip gives the correction. Press it to set it, or answer stet and the words stay as you wrote them. With F7 the keys do the rest: Enter sets it, S lets it stand, N goes on to the next. Typing on puts the slip away.",
        image: "/assets/manual/copy-desk/01-a-slip-beside-the-line.webp",
        alt: "The editor with five places underlined in red, and a small slip in the right margin that proposes There for Their, with a key to set it and one to let it stand.",
        width: 1440,
        height: 900,
      },
      {
        title: "The red end puts right",
        instruction:
          "Tools on the Board has the whole proof. What is struck through is yours; what is written above it is the desk's. Press a line and the page goes to it. The driver's could of is on the proof, though it was not underlined before the Board was opened: people do talk like that, so you decide. The key marked sure sets only what leaves no doubt, all at once, and one Undo takes it back.",
        image: "/assets/manual/copy-desk/02-put-right.webp",
        alt: "The Board's Tools tab beside the page: a strip of bars for the sentences, a pencil with a red and a blue end, and a list of corrections in proofreaders' marks, one of them opened to show its reason.",
        width: 1440,
        height: 900,
      },
      {
        title: "The blue end weighs",
        instruction:
          "Press Weigh for what is not wrong but may be better: words that could go, a worn phrase, a weak one, an echo. These are opinions, and they only show in the text while the blue end is turned up. The strip above marks the sentences they are in.",
        image: "/assets/manual/copy-desk/03-weigh.webp",
        alt: "The same page with the pencil turned to its blue end: In order to, very important and At the end of the day have dashed blue lines in the text, and the list proposes shorter wording for each.",
        width: 1440,
        height: 900,
      },
      {
        title: "Look in the type case",
        instruction:
          "Put the cursor in a word and open the case at the foot. The words near it lie where they would take the sentence: up for more formal, down for plainer, to the right for warmer. If the word has more than one sense, choose the one you mean. Press a word to set it.",
        image: "/assets/manual/copy-desk/04-the-type-case.webp",
        alt: "The type case open below the proof, with the word thick in the middle compartment beside deep and dense, and heavy in the compartment for cooler, plainer words.",
        width: 1440,
        height: 900,
      },
    ],
  },
  "the-set": {
    title: "Find out what she can see from there",
    summary:
      "Morgan's second chapter puts two people, a letter and an iron pillar into one small ferry office. Something about it doesn't add up.",
    note: "Actual app screenshots with a fictional scene. The plan, the views and the disagreements were worked out in the browser; no model was asked. In the last one the key belongs to a stand-in for World Labs, and nothing was sent.",
    steps: [
      {
        title: "The set at this sentence",
        instruction:
          "With the cursor in a sentence, press Shift F8. The slip shows the place as it stands there: who is where, which way they face, where the light falls. The page says Mara cannot see the clock from the door. The plan says nothing is in the way. Change the words, leave it, or open the set. Typing on puts the slip away.",
        image: "/assets/manual/the-set/01-beside-the-line.webp",
        alt: "The editor with the cursor in the sentence about the clock, and a slip in the right margin with a small plan of the ferry office, the two people in it, and the sentence set beside what the plan says.",
        width: 1440,
        height: 900,
      },
      {
        title: "Put the place up",
        instruction:
          "Choose four walls, then press the things waiting in the tray and they are set down where the words put them: behind the counter, in the corner, under the lamp. Drag them where you see them, or use the arrow keys. Each still quotes the sentence that brought it. Anything the words forgot can be fetched from the store room.",
        image: "/assets/manual/the-set/02-the-tray.webp",
        alt: "The set room: the scene's words on the left, a hand-drawn plan of a room with a stove, a desk, a ticket counter and a door in the middle, and the things still to be set down waiting below it.",
        width: 1440,
        height: 900,
      },
      {
        title: "Read the words against the plan",
        instruction:
          "Press a sentence and everybody goes to where they are in it. The line on the plan is what Mara looks along. The clock is in plain sight, 2.4 metres off, so the sentence and the plan cannot both be right. The writer decides. Move the pillar, turn her round, change the words, or leave it, and it is not raised again.",
        image: "/assets/manual/the-set/03-what-is-true.webp",
        alt: "The set room with the sentence about the clock chosen, a line of sight from Mara to the clock drawn on the plan, and the page and the plan set side by side at the right.",
        width: 1440,
        height: 900,
      },
      {
        title: "Stand where she stands",
        instruction:
          "Press a name to look from that person's eyes, and open the view large to turn and walk about in it. It is drawn from the plan at once, at no cost. Beside it is what she has in front of her, what is behind her, what is hidden and by what, and whom she could hear.",
        image: "/assets/manual/the-set/04-from-her-eyes.webp",
        alt: "A large pen drawing of the ferry office from where Mara stands, with Tomas behind the counter on the left and the pillar in front of the desk on the right, and a list of what is in front of her, behind her and hidden.",
        width: 1440,
        height: 900,
      },
      {
        title: "Read the docket before anything is painted",
        instruction:
          "The brush asks World Labs' Atlas to paint over the drawing, on your own key and your own account. First the docket shows what goes: the depths of the plan, and the words, which you can change. It says where they go and what is known about the price. Send it is the only key that spends anything, and Not now costs nothing.",
        image: "/assets/manual/the-set/05-before-it-goes.webp",
        alt: "A docket under the drawn view listing the depth picture and the words that would be sent to World Labs, what it costs as far as it is published, and the keys Send it and Not now.",
        width: 1440,
        height: 900,
      },
    ],
  },
  "story-wall": {
    title: "File it, and go on writing",
    summary:
      "Morgan is between essays and trying a mystery. The boathouse door was locked, the boatman has an alibi, and it has to hold for six chapters.",
    note: "Actual app screenshots with a short fictional mystery, filed by hand. Everything on them was worked out in the browser; no model was asked.",
    steps: [
      {
        title: "A slip beside the line",
        instruction:
          "Select the words and press the shortcut, or the small diagram beside the selection. They are filed before you have read the slip. Here the wall took the locked door for a clue and asks what left it. Press any underlined word to change it, or one of the five signs if it is a happening, somebody's word, a fact or a law instead. Undo takes it back. Typing on puts the slip away.",
        image: "/assets/manual/story-wall/01-filed-beside-the-line.webp",
        alt: "The editor with the words about the locked boathouse door marked, and a small slip in the right margin that files them as a clue, with its title, what left it, and that this passage shows it.",
        width: 1440,
        height: 900,
      },
      {
        title: "What this scene owes",
        instruction:
          "The Story tab follows the cursor. For this scene it gives the place and the hour, who is there and how much each of them knows, and everything filed on the page with what the passage does: shows it, hints at it, looks away. Below that it says what is still unpaid. The brass button was last heard of 550 words ago. Julian is in pencil, because the text names him and nobody has said he is there.",
        image: "/assets/manual/story-wall/02-the-scene-on-the-board.webp",
        alt: "The editorial board's Story tab beside the manuscript, listing the place and hour of the scene, who is present, what is filed in it, a clue not paid so far and one not heard of for a while; the filed words are underlined in the text.",
        width: 1440,
        height: 900,
      },
      {
        title: "Everyone against the clock",
        instruction:
          "On the wall, Whereabouts lays the places down the side and the hours along the top. A solid mark is where somebody was; a dashed one is where they say they were. The red threads do not hold. Julian cannot walk forty minutes in fifteen, and the kitchen and the library cannot both be true. Drag a mark to another hour or place to see whether that mends it. The arrow keys move between marks, and Alt with an arrow carries one. The first date you file names the days; if it was wrong, correct the first day at the foot of the queries.",
        image: "/assets/manual/story-wall/03-whereabouts.webp",
        alt: "The story wall in its Whereabouts view: chapters and hours along the top, places down the side, people as initials joined by lines, two red lines where the times cannot hold, and the queries written out on the right.",
        width: 1440,
        height: 900,
      },
      {
        title: "Ask what if",
        instruction:
          "Open a question and choose another answer. The wall shows the story as it would be if it was Tom: three passages still tell it the old way, two clues point at the doctor and would need explaining, and Tom would be in two places at ten. Change more while it stands, and each thing is listed and can be put back alone. Keep it all, set it aside to come back to, or put it back. Until you keep it nothing is filed, and the manuscript is not touched either way.",
        image: "/assets/manual/story-wall/04-what-if.webp",
        alt: "The Suspicion view while trying Tom Abel as the culprit, with Keep it, Set it aside and Put it back above a list of the passages and clues that would no longer work.",
        width: 1440,
        height: 900,
      },
    ],
  },
} satisfies ManualGuides;
