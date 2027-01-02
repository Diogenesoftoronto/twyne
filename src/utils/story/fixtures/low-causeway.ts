/**
 * "The Low Causeway", a short mystery written for Twyne.
 *
 * It is the wall's own test piece and the finished example a writer can open.
 * It works, except in ten places where something was left wrong on purpose,
 * one of each kind the wall looks for:
 *
 *   planted and never paid        the brass button
 *   paid and never planted        the spare key
 *   planted once, long ago        nobody answered at the surgery
 *   planted a page before it pays the torn page
 *   acting on what isn't known    Ruth, and the new will
 *   two claims, one evening       Ruth's word and Mrs Pell's
 *   nowhere near in time          Julian, from the library to the Anchor
 *   impossible to guess           Ines, whose alibi stands to the last page
 *   too easy to guess             Julian, and the will
 *   nothing behind it             Julian's watch
 *   a law broken                  the causeway at half past ten
 *   said two ways                 Mrs Pell's eyes
 */
import { makeAnchor } from "../anchors";
import type { StoryName } from "../names";
import { chapterFromHtml } from "../text";
import { readWhenText } from "../time";
import {
  emptyStory,
  said,
  type StoryFile,
  type StoryItem,
  type StoryKind,
  type Telling,
  type TellingHow,
} from "../types";

const CHAPTERS: [title: string, scenes: string[][]][] = [
  [
    "The Low Causeway",
    [
      [
        "Twice a day the sea came for the road to Skerry House, and that week it was the night tide that meant it. From nine at night until one in the morning the causeway lay under water, and nobody crossed it then, because nobody who had tried had come back to recommend it.",
        "Ruth Thorne had lived on the wrong side of it for six years and still counted the marker posts. It was forty minutes from the house to the village on foot, if you did not stop, and Tom Abel never let her stop.",
        "“Weather,” he said, and nodded at a sky with nothing in it. He had the boat to see to, and walked as if he were already late for it.",
        "At the ninth post something shone between the stones. Ruth bent and picked up a brass button with an anchor on it, the thread still in its eye, and put it in her glove, because her uncle liked to be brought things.",
        "Mrs Pell had the door open before they reached it. Mrs Pell’s grey eyes counted the change in every face that came in from the village, and they counted Ruth’s now.",
        "“He’s had the doctor since five,” she said. “And before that he was writing.”",
      ],
      [
        "They sat down four to supper, with one chair empty. Edmund Thorne was at the head of his own table, his nephew Julian on his left, Ruth on his right, and Dr Marlow across from the chair that had been his brother’s. The brother had been dead ten years. Nobody had ever asked for the chair to be taken away.",
        "Edmund ate nothing. “I have turned up an old paper, Ines,” he said to the doctor, across the salt. “I mean to show it to Constable Wren in the morning.”",
        "“Then I hope it is a dull one,” said Ines Marlow.",
        "Julian laughed, and stopped when he found he was doing it alone. He had been home a week and had sold his watch. There was a pale band on his wrist where it used to be.",
        "At half past eight the doctor put on her coat. She would not have Tom and the boat; she had good boots, she said, and half an hour in hand. Ruth and her uncle stood in the porch and watched her lantern go down to the causeway and out along the posts, getting smaller, until the bend took it. When they came in, Julian was just shutting the library door.",
      ],
    ],
  ],
  [
    "The Lamp",
    [
      [
        "At nine the sea closed the road, and the house changed its sound. Ruth sat in the library with her uncle’s letters. From the window she could see the boathouse, and the lamp in it, where he went at night to be out of the way of his family.",
        "She ought to have been thinking about the letters. She thought about the new will instead, and about who would be the poorer for it.",
        "Julian came in at a quarter to ten, for a book, and did not take one. There was ink on his cuff, fresh enough to shine.",
        "“You’ve been writing,” she said.",
        "“I’ve been reading,” said Julian.",
        "The lamp in the boathouse went out at ten. She knew it was ten because the clock on the stairs was striking, and she remembered thinking that he was early.",
        "Julian stayed until half past ten, talking about money in the way of a man who hopes to be asked how much. Then he said good night, and shut the door with great care.",
      ],
      [
        "By eleven Edmund had not come in for his drops. Mrs Pell stood at the telephone in the hall and asked the exchange for the surgery, and let it ring while the fog came up to the windows. Nobody answered.",
        "“Asleep,” said Mrs Pell, “or out on a birth,” and she hung the receiver on its hook as if it had been rude to her.",
        "She went out as far as the yard with a lantern, called twice, and came back. The fog had the boathouse. He had slept down there before.",
      ],
    ],
  ],
  [
    "Low Water",
    [
      [
        "Tom Abel found him at seven on Wednesday morning. Edmund Thorne was lying beside the skiff with his hat on, and the boathouse door had been locked behind him. Tom had put his shoulder to it.",
        "It was very quiet. Tom’s oilskin was hanging on its nail, running with water, though it had not rained.",
        "“Send for the doctor,” said Ruth, and Julian went up to the telephone. She looked at the kitchen clock because there was nothing else she could bear to look at. The doctor was with them in ten minutes.",
        "She knelt on the wet boards in her good boots, and said that he had been dead since about ten, and that it would have been quick. She said it kindly. She had been coming to the house for longer than Ruth had lived in it.",
      ],
      [
        "Constable Wren came over at nine, with the road dry and his trousers clipped, and started with the boatman.",
        "“I was at the Anchor,” said Tom. “Nine till past eleven, at the dominoes. You’ll find plenty who lost money to me.”",
        "Wren wrote it down. He wrote everything down, slowly, like a man icing a cake.",
        "“And the oilskin?”",
        "“Somebody’s had it,” said Tom.",
      ],
    ],
  ],
  [
    "What Was Said",
    [
      [
        "They went into the library one at a time, and Wren sat at the table with the blotter pushed to one side.",
        "“Mrs Pell and I were in here until half past ten,” said Ruth. “She was hemming.” She had not known she was going to say it, and once it was said it seemed a small thing to leave where it was. “The lamp went out at ten,” she added, because that at least was true.",
        "“I was alone in the kitchen from nine to eleven,” said Mrs Pell. “I had the silver to do. I always have the silver to do.”",
        "Julian went in with one cuff turned under, and came out again very soon.",
        "“I was over the water before nine,” said Dr Marlow, “and at the surgery from nine until you sent for me in the morning. I am sorry to be so dull. Once the sea has the road, Constable, nobody crosses it. You might ask it.”",
        "“You came quickly, on Wednesday,” said Wren.",
        "“One does,” said the doctor.",
      ],
      [
        "Mrs Pell told her about the will at noon, while they were doing the plates.",
        "“He made it on Tuesday, at four, with nobody in the room but me,” she said. “I was to sign. Just me. I said, Mr Thorne, doesn’t it want two? And he said one honest hand was worth a pair.”",
        "Ruth put down the plate. It was the first she had heard of any will.",
        "A will wants two witnesses. She knew that much from the letters. With one it was only another letter.",
        "“And it’s gone,” said Mrs Pell. “It was in the blotter on the library table, and it’s gone.”",
      ],
    ],
  ],
  [
    "The Anchor",
    [
      [
        "The landlord of the Anchor had a memory like a slate, and on Thursday afternoon he had still not wiped Tuesday.",
        "“Tom Abel sat there from nine until eleven and took four shillings off me,” he said.",
        "“And Mr Julian?” said Wren.",
        "“Came in at a quarter to eleven,” said the landlord. “Wet to the knee. Had brandy. Said he’d walked over.”",
        "Wren wrote that down as well, and underlined it, and paid for his own tea.",
      ],
      [
        "“I took it,” said Julian.",
        "He said it to the library fire, that evening, before anybody had asked him anything. “I took the will out of the blotter while you were all in the porch, and I put it in that grate. It left everything to the lifeboat.” He looked at his cuff. “He’d hardly blotted it.”",
        "He had borrowed the oilskin, too. It was Tom’s; it was on the nail; the night was foul, and he had wanted a drink more than he had ever wanted anything, and he had not thought.",
        "Mrs Pell’s brown eyes rested on him for some time. Then she went to make up the fire he had burnt it in.",
      ],
    ],
  ],
  [
    "The Tide Table",
    [
      [
        "The tide table hung on its string by the telephone, where it had hung every year of Ruth’s life, and she had looked at it every day without seeing it. That night she saw it. The page for November had been torn out, and not by anyone in a hurry.",
        "Nobody in the house needed to be told the tides. Somebody had needed to be sure of them.",
      ],
      [
        "“You told us nobody crosses,” Ruth said to the doctor. It was eleven, and the fire was low. “You were quite right. You didn’t. You went as far as the bend, where the porch can’t see, and you put out your lantern and came back.”",
        "“I was at the surgery,” said Ines Marlow.",
        "“Mrs Pell rang the surgery at eleven on Tuesday and nobody answered. We forgot it. By the morning there was something worse to remember.” She found that her voice was steady, and went on using it. “And on Wednesday you were with us in ten minutes. It is forty from the surgery. It is about ten from the boathouse loft, for somebody who has to go round by the road and look as if she had hurried.”",
        "Wren turned a page.",
        "“The lamp went out at ten,” said Ruth. “The door was locked, with the spare key that hangs under the third slate, as every one of us knows. And you needed the sea to shut the road at nine, with you on this side of it, so you tore out the page to be certain. You couldn’t very well put it back.”",
        "The doctor looked at her boots, which were good ones.",
        "“Ten years ago I signed a certificate for his brother that was not true,” she said. “I was asked to, and I was young, and I was paid. He found it on Monday.”",
        "Nobody helped her.",
        "“I killed him,” said Ines Marlow, “because he was going to be honest at my expense.”",
        "Outside, the sea had the road. It was a quarter past eleven, and it would be the better part of two hours before anyone could leave.",
      ],
    ],
  ],
];

const folio = (chapter: number) => `low-causeway-${chapter}`;

export interface StoryExample {
  title: string;
  chapters: { folio: string; title: string; html: string }[];
  names: StoryName[];
  file: StoryFile;
}

const DAY1 = "1924-11-04";
const when = (text: string, day = 1) => {
  const {
    text: words,
    from,
    to,
    span,
  } = readWhenText(text, {
    day1: DAY1,
    day,
  });
  return said({ text: words, from, to, span });
};

function build(): StoryExample {
  const chapters = CHAPTERS.map(([title, scenes], i) => ({
    folio: folio(i + 1),
    title: `${i + 1}. ${title}`,
    html: scenes
      .map((scene) => scene.map((p) => `<p>${p}</p>`).join(""))
      .join("<hr>"),
  }));
  const texts = chapters.map((c) => chapterFromHtml(c.folio, c.title, c.html));

  const cite = (chapter: number, words: string) => {
    const { text } = texts[chapter - 1];
    const at = text.indexOf(words);
    if (at < 0) throw new Error(`Not in chapter ${chapter}: ${words}`);
    return makeAnchor(folio(chapter), text, at, at + words.length);
  };
  let count = 0;
  const tell = (
    how: TellingHow,
    chapter: number,
    words: string,
    more: Partial<Telling> = {},
  ): Telling => ({
    id: `t${++count}`,
    how,
    anchor: cite(chapter, words),
    ...more,
  });
  const file = (
    kind: StoryKind,
    id: string,
    label: string,
    more: Partial<StoryItem> = {},
  ): StoryItem => ({
    id,
    kind,
    label,
    tellings: [],
    createdAt: 1,
    updatedAt: 1,
    ...more,
  });
  const name = (
    id: string,
    kind: StoryName["kind"],
    value: string,
    aliases: string[] = [],
    note?: string,
  ): StoryName => said({ id, kind, name: value, aliases, note, updatedAt: 1 });

  return {
    title: "The Low Causeway",
    chapters,
    names: [
      name("ruth", "person", "Ruth Thorne", ["Ruth"], "Edmund’s niece"),
      name(
        "edmund",
        "person",
        "Edmund Thorne",
        ["Edmund", "Mr Thorne"],
        "Owns Skerry House",
      ),
      name(
        "julian",
        "person",
        "Julian Thorne",
        ["Julian", "Mr Julian"],
        "Edmund’s nephew",
      ),
      name(
        "ines",
        "person",
        "Ines Marlow",
        ["Dr Marlow", "Ines", "the doctor"],
        "The village doctor",
      ),
      name("pell", "person", "Mrs Pell", [], "Keeps the house"),
      name("tom", "person", "Tom Abel", ["Tom", "the boatman"], "Has the boat"),
      name("wren", "person", "Constable Wren", ["Wren"], "The law"),
      name("landlord", "person", "the landlord", [
        "the landlord of the Anchor",
      ]),
      name("house", "place", "Skerry House", ["the house"]),
      name("library", "place", "the library"),
      name("kitchen", "place", "the kitchen"),
      name("boathouse", "place", "the boathouse"),
      name("causeway", "place", "the causeway"),
      name("anchor", "place", "the Anchor"),
      name("surgery", "place", "the surgery"),
    ],
    file: {
      ...emptyStory(),
      day1: DAY1,
      updatedAt: 1,
      profiles: [
        {
          id: "ines",
          wants: "To go on being trusted",
          secret: "The certificate she signed for Edmund’s brother",
          speaks: "Dry, short, never a word she could be held to",
        },
        {
          id: "julian",
          wants: "Money, before anyone asks what for",
          ties: [{ to: "edmund", what: "nephew, and in his debt" }],
        },
        {
          id: "ruth",
          wants: "To be told things",
          ties: [{ to: "edmund", what: "niece; keeps his letters" }],
        },
        { id: "library", within: "house" },
        { id: "kitchen", within: "house" },
      ],
      travel: [
        { a: "house", b: "boathouse", minutes: 5 },
        { a: "house", b: "causeway", minutes: 5 },
        { a: "house", b: "anchor", minutes: 40 },
        { a: "causeway", b: "anchor", minutes: 35 },
        { a: "anchor", b: "surgery", minutes: 5 },
      ],
      items: [
        /* What happened ------------------------------------------------ */
        file("happening", "certificate", "Ines signs a false certificate", {
          who: ["ines"],
          where: "surgery",
          when: when("ten years ago"),
          tellings: [
            tell("hints", 1, "I have turned up an old paper, Ines"),
            tell(
              "pays",
              6,
              "Ten years ago I signed a certificate for his brother that was not true",
            ),
          ],
        }),
        file("happening", "watch", "Julian sells his watch", {
          who: ["julian"],
          when: when("last week"),
          tellings: [tell("shows", 1, "had sold his watch")],
        }),
        file("happening", "found-paper", "Edmund finds the certificate", {
          who: ["edmund"],
          where: "library",
          when: when("last Monday"),
          causes: ["certificate"],
          tellings: [tell("pays", 6, "He found it on Monday.")],
        }),
        file("happening", "will", "Edmund makes a new will", {
          who: ["edmund"],
          saw: ["pell"],
          where: "library",
          when: when("four in the afternoon"),
          causes: ["watch"],
          under: ["witnesses"],
          excused: ["witnesses"],
          tellings: [
            tell("uses", 2, "She thought about the new will instead", {
              who: ["ruth"],
            }),
            tell(
              "says",
              4,
              "He made it on Tuesday, at four, with nobody in the room but me",
              { who: ["ruth"], by: "told" },
            ),
          ],
        }),
        file(
          "happening",
          "threat",
          "Edmund tells Ines he will go to the constable",
          {
            who: ["edmund", "ines"],
            saw: ["ruth", "julian"],
            where: "house",
            when: when("at supper"),
            causes: ["found-paper"],
            tellings: [
              tell(
                "shows",
                1,
                "I mean to show it to Constable Wren in the morning.",
              ),
            ],
          },
        ),
        file("happening", "sets-out", "Ines sets out over the causeway", {
          who: ["ines"],
          saw: ["ruth", "edmund"],
          where: "causeway",
          when: when("half past eight in the evening"),
          causes: ["threat"],
          under: ["tide"],
          bears: [{ question: "q-will", answer: "a-ruth", way: "against" }],
          tellings: [
            tell(
              "shows",
              1,
              "Ruth and her uncle stood in the porch and watched her lantern go down to the causeway",
            ),
          ],
        }),
        file(
          "happening",
          "turns-back",
          "Ines puts out her lantern and turns back",
          {
            who: ["ines"],
            where: "causeway",
            when: when("just before nine that night"),
            causes: ["threat", "sets-out"],
            tellings: [
              tell("hides", 1, "until the bend took it"),
              tell("pays", 6, "you put out your lantern and came back"),
            ],
          },
        ),
        file("happening", "takes-will", "Julian burns the will", {
          who: ["julian"],
          where: "library",
          when: when("half past eight in the evening"),
          causes: ["will"],
          tellings: [
            tell("hints", 1, "Julian was just shutting the library door"),
            tell(
              "pays",
              5,
              "I took the will out of the blotter while you were all in the porch, and I put it in that grate.",
            ),
          ],
        }),
        file("happening", "sits", "Julian sits with Ruth", {
          who: ["julian", "ruth"],
          where: "library",
          when: when("from a quarter to ten until half past ten at night"),
          causes: ["takes-will"],
          tellings: [tell("shows", 2, "Julian stayed until half past ten")],
        }),
        file("happening", "murder", "Ines kills Edmund", {
          who: ["ines", "edmund"],
          where: "boathouse",
          when: when("ten that night"),
          causes: ["threat", "turns-back"],
          tellings: [
            tell("hides", 3, "it would have been quick"),
            tell("pays", 6, "I killed him"),
          ],
        }),
        file("happening", "dominoes", "Tom plays dominoes at the Anchor", {
          who: ["tom", "landlord"],
          where: "anchor",
          when: when("from nine until eleven that night"),
          chance: true,
          tellings: [
            tell("shows", 5, "Tom Abel sat there from nine until eleven"),
          ],
        }),
        file("happening", "crosses", "Julian walks over the causeway", {
          who: ["julian"],
          where: "causeway",
          when: when("between half past ten and a quarter to eleven at night"),
          causes: ["takes-will"],
          under: ["tide"],
          tellings: [tell("says", 5, "Said he’d walked over.")],
        }),
        file("happening", "brandy", "Julian drinks at the Anchor", {
          who: ["julian"],
          saw: ["landlord", "tom"],
          where: "anchor",
          when: when("a quarter to eleven at night"),
          causes: ["crosses"],
          tellings: [tell("shows", 5, "Came in at a quarter to eleven")],
        }),
        file("happening", "rings", "Mrs Pell rings the surgery", {
          who: ["pell"],
          where: "house",
          when: when("eleven that night"),
          causes: ["murder"],
          tellings: [
            tell("shows", 2, "Mrs Pell stood at the telephone in the hall"),
          ],
        }),
        file("happening", "finds", "Tom finds Edmund", {
          who: ["tom"],
          where: "boathouse",
          when: when("seven in the morning", 2),
          causes: ["murder"],
          tellings: [
            tell(
              "shows",
              3,
              "Tom Abel found him at seven on Wednesday morning.",
            ),
          ],
        }),
        file("happening", "comes", "The doctor comes", {
          who: ["ines"],
          saw: ["ruth"],
          where: "boathouse",
          when: when("ten past seven in the morning", 2),
          causes: ["finds"],
          tellings: [
            tell("shows", 3, "She knelt on the wet boards in her good boots"),
          ],
        }),

        /* What is there to be noticed ---------------------------------- */
        file("clue", "button", "A brass button", {
          tellings: [tell("shows", 1, "a brass button with an anchor on it")],
        }),
        file("clue", "key", "The spare key", {
          from: "murder",
          tellings: [
            tell("pays", 6, "the spare key that hangs under the third slate"),
          ],
        }),
        file("clue", "unanswered", "Nobody answered at the surgery", {
          from: "turns-back",
          bears: [{ question: "q-killer", answer: "a-ines", way: "for" }],
          tellings: [
            tell("shows", 2, "Nobody answered."),
            tell(
              "pays",
              6,
              "Mrs Pell rang the surgery at eleven on Tuesday and nobody answered.",
            ),
          ],
        }),
        file("clue", "ten-minutes", "The doctor came in ten minutes", {
          from: "comes",
          bears: [{ question: "q-killer", answer: "a-ines", way: "for" }],
          tellings: [
            tell("hints", 3, "The doctor was with them in ten minutes."),
            tell("hints", 4, "You came quickly, on Wednesday"),
            tell(
              "pays",
              6,
              "on Wednesday you were with us in ten minutes. It is forty from the surgery.",
            ),
          ],
        }),
        file("clue", "page", "The torn page", {
          from: "murder",
          tellings: [
            tell("shows", 6, "The page for November had been torn out"),
            tell("pays", 6, "you tore out the page to be certain"),
          ],
        }),
        file("clue", "lamp", "The lamp goes out at ten", {
          from: "murder",
          tellings: [
            tell("shows", 2, "The lamp in the boathouse went out at ten."),
            tell("shows", 4, "The lamp went out at ten,"),
            tell("pays", 6, "The lamp went out at ten,"),
          ],
        }),
        file("clue", "oilskin", "Tom’s wet oilskin", {
          misleads: true,
          from: "crosses",
          bears: [{ question: "q-killer", answer: "a-tom", way: "for" }],
          tellings: [
            tell(
              "shows",
              3,
              "Tom’s oilskin was hanging on its nail, running with water",
            ),
            tell("pays", 5, "He had borrowed the oilskin, too."),
          ],
        }),
        file("clue", "cuff", "Ink on Julian’s cuff", {
          from: "takes-will",
          bears: [{ question: "q-will", answer: "a-julian", way: "for" }],
          tellings: [
            tell("shows", 2, "There was ink on his cuff"),
            tell("hints", 4, "Julian went in with one cuff turned under"),
            tell("pays", 5, "He looked at his cuff."),
          ],
        }),

        /* What people say ---------------------------------------------- */
        file("claim", "tom-says", "Tom was at the Anchor", {
          speaker: "tom",
          who: ["tom"],
          where: "anchor",
          when: when("from nine till past eleven that night"),
          truth: "true",
          tellings: [
            tell("says", 3, "Nine till past eleven, at the dominoes.", {
              who: ["wren"],
              by: "told",
            }),
          ],
        }),
        file("claim", "ruth-says", "Ruth sat with Mrs Pell", {
          speaker: "ruth",
          who: ["ruth", "pell"],
          where: "library",
          when: when("until half past ten at night"),
          tellings: [
            tell("says", 4, "Mrs Pell and I were in here until half past ten", {
              who: ["wren"],
              by: "told",
            }),
          ],
        }),
        file("claim", "pell-says", "Mrs Pell was alone in the kitchen", {
          speaker: "pell",
          who: ["pell"],
          where: "kitchen",
          when: when("from nine to eleven that night"),
          tellings: [
            tell("says", 4, "I was alone in the kitchen from nine to eleven", {
              who: ["wren"],
              by: "told",
            }),
          ],
        }),
        file("claim", "ines-says", "Ines was at the surgery all night", {
          speaker: "ines",
          who: ["ines"],
          where: "surgery",
          when: {
            text: "from nine until morning",
            from: 1260,
            to: 1860,
            span: true,
          },
          truth: "false",
          against: "turns-back",
          tellings: [
            tell(
              "says",
              4,
              "at the surgery from nine until you sent for me in the morning",
              { who: ["wren"], by: "told" },
            ),
            tell("pays", 6, "You were quite right. You didn’t."),
          ],
        }),

        /* What is so --------------------------------------------------- */
        file("fact", "eyes-grey", "Mrs Pell has grey eyes", {
          about: "pell",
          aspect: "eyes",
          value: "grey",
          tellings: [tell("shows", 1, "Mrs Pell’s grey eyes")],
        }),
        file("fact", "eyes-brown", "Mrs Pell has brown eyes", {
          about: "pell",
          aspect: "eyes",
          value: "brown",
          tellings: [tell("shows", 5, "Mrs Pell’s brown eyes")],
        }),
        file("law", "tide", "The sea has the road", {
          allows:
            "Crossing on foot from one in the morning until nine at night",
          limits: "Nobody crosses between nine at night and one in the morning",
          cost: "Forty minutes from the house to the village",
          only: { hours: [60, 1260] },
          tellings: [
            tell(
              "shows",
              1,
              "From nine at night until one in the morning the causeway lay under water",
            ),
            tell(
              "uses",
              4,
              "Once the sea has the road, Constable, nobody crosses it.",
            ),
          ],
        }),
        file("law", "witnesses", "A will wants two witnesses", {
          limits: "With one signature it is only a letter",
          only: { witnesses: 2 },
          tellings: [tell("shows", 4, "A will wants two witnesses.")],
        }),
      ],
      questions: [
        {
          id: "q-killer",
          text: "Who killed Edmund Thorne?",
          about: "murder",
          truth: "a-ines",
          answers: [
            { id: "a-ines", text: "Ines Marlow", who: "ines" },
            { id: "a-tom", text: "Tom Abel", who: "tom" },
            { id: "a-julian-killer", text: "Julian Thorne", who: "julian" },
            { id: "a-pell", text: "Mrs Pell", who: "pell" },
          ],
          reveal: tell("pays", 6, "You told us nobody crosses"),
        },
        {
          id: "q-will",
          text: "Who took the will?",
          about: "takes-will",
          truth: "a-julian",
          answers: [
            { id: "a-julian", text: "Julian Thorne", who: "julian" },
            { id: "a-ruth", text: "Ruth Thorne", who: "ruth" },
          ],
          reveal: tell("pays", 5, "I took it"),
        },
      ],
      scenes: [
        {
          id: "s-road",
          anchor: cite(1, "Twice a day the sea came"),
          when: when("late afternoon"),
          where: "causeway",
          present: ["ruth", "tom"],
        },
        {
          id: "s-supper",
          anchor: cite(1, "They sat down four to supper"),
          when: when("supper"),
          where: "house",
          present: ["edmund", "julian", "ruth", "ines"],
        },
        {
          id: "s-library",
          anchor: cite(2, "At nine the sea closed the road"),
          when: when("from nine until half past ten at night"),
          where: "library",
          present: ["ruth", "julian"],
        },
        {
          id: "s-hall",
          anchor: cite(2, "By eleven Edmund had not come in"),
          when: when("eleven at night"),
          where: "house",
          present: ["pell"],
        },
        {
          id: "s-found",
          anchor: cite(3, "Tom Abel found him at seven"),
          when: when("seven in the morning", 2),
          where: "boathouse",
          present: ["tom", "ruth"],
        },
        {
          id: "s-tom",
          anchor: cite(3, "Constable Wren came over at nine"),
          when: when("nine in the morning", 2),
          where: "kitchen",
          present: ["wren", "tom"],
        },
        {
          id: "s-said",
          anchor: cite(4, "They went into the library one at a time"),
          when: when("late morning", 2),
          where: "library",
          present: ["wren", "ruth", "pell", "ines"],
        },
        {
          id: "s-plates",
          anchor: cite(4, "Mrs Pell told her about the will"),
          when: when("noon", 2),
          where: "kitchen",
          present: ["pell", "ruth"],
        },
        {
          id: "s-anchor",
          anchor: cite(5, "The landlord of the Anchor had a memory"),
          when: when("afternoon", 3),
          where: "anchor",
          present: ["wren", "landlord"],
        },
        {
          id: "s-fire",
          anchor: cite(5, "I took it"),
          when: when("early evening", 3),
          where: "library",
          present: ["julian", "ruth", "pell"],
        },
        {
          id: "s-table",
          anchor: cite(6, "The tide table hung on its string"),
          when: when("ten at night", 3),
          where: "house",
          present: ["ruth"],
        },
        {
          id: "s-told",
          anchor: cite(6, "You told us nobody crosses"),
          when: when("eleven at night", 3),
          where: "library",
          present: ["ruth", "ines", "wren", "pell"],
        },
      ],
    },
  };
}

let built: StoryExample | null = null;
/** Built once; callers that change it work on a copy. */
export const lowCauseway = (): StoryExample => (built ??= build());
