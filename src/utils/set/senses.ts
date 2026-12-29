/**
 * What the words of a scene give to each sense. It is a scan of English words
 * on this device: what it finds is there, and what it does not find may be too.
 */
import { hoursIn } from "./claims";
import { SENSES, type SetIdea, type SetScene, type SetSense } from "./model";
import type { PageLine } from "./page";
import { SET_NOUNS } from "./pieces";

export const SENSE_NAMES: Record<SetSense, string> = {
  light: "Light",
  sound: "Sound",
  smell: "Smell",
  touch: "Touch",
  movement: "Movement",
  place: "Place",
  time: "Time",
  tension: "Pressure",
};

/** Words by their stems: "~" takes the endings a verb or a noun has. */
const WORDS: Record<SetSense, string> = {
  light:
    "light~ lit unlit lamp~ lamplight lantern~ candle~ candlelight sun sunlight sunlit sunshine moon moonlight moonlit starlight daylight firelight shadow~ shadowy shade shaded dark darker darkness darken~ dim dimly dimmed dimming dusk twilight bright brighter brightly brightness glow~ gleam~ glint~ glimmer~ glitter~ glare~ glaring shine shines shining shone flicker~ flash~ flame~ blaze~ blazing gloom gloomy murky pale neon sparkle~ dazzle~ dazzling",
  sound:
    "sound~ hear hears heard hearing listen~ noise~ noisy noisily silence~ silent silently quiet quietly hush~ loud louder loudly voice~ whisper~ murmur~ mutter~ mumble~ shout~ yell~ scream~ shriek~ laugh~ laughter sing sings sang sung singing song~ music ring rings rang ringing bell~ knock~ bang~ slam slams slammed slamming thud~ thump~ crash~ creak~ squeak~ rattle~ rattling clatter~ clang~ clink~ click~ tick~ hum hums hummed humming buzz~ hiss~ roar~ rumble~ rumbling rustle~ rustling thunder~ echo~ splash~ patter~ drum~ drummed drumming howl~ bark~ growl~ groan~ moan~ sigh~ whistle~ whistling footstep~ siren~",
  smell:
    "smell~ smelt scent~ stink~ stank stunk stench reek~ odour~ odor~ perfume~ fragrant fragrance whiff~ sniff~ aroma~ musty fusty acrid pungent rancid fume~",
  touch:
    "touch~ cold colder coldness warm warmer warmth warmed hot hotter heat cool cooler chill chilled chilly icy freezing damp wet wetter soaked soaking dry rough smooth soft softly sticky slick slippery greasy gritty numb sting~ stung prickle~ itch~ itchy draught~ breeze~ wool woollen velvet grip~ gripped gripping squeeze~ squeezing stroke~ stroking press~ shiver~ sweat~ sweaty ache~ aching",
  movement:
    "walk~ run runs ran running turn~ reach~ lift~ fall falls fell falling step steps stepped stepping pull~ push~ stumble~ stumbling cross crosses crossed crossing climb~ jump~ leap~ leapt creep~ crept slip slips slipped slipping slide slides slid sliding rush~ hurry hurries hurried hurrying flee flees fled tremble~ trembling shake shakes shook shaking nod nods nodded nodding lean~ leant bend bends bent bending kneel~ knelt rise rises rose rising sit sits sat sitting stand stands stood standing sway~ carry carries carried carrying throw throws threw throwing drag drags dragged dragging went go goes going gone came come comes coming pace~ pacing drift~ duck~ dive~ dived diving swing swings swung swinging",
  place:
    "room~ hall hallway corridor~ kitchen~ bedroom~ bathroom~ parlour~ parlor~ office~ attic~ cellar~ basement~ landing yard~ garden~ house~ cottage~ cabin~ hut~ flat apartment~ hotel~ inn pub church~ chapel~ school~ shop~ station~ platform~ street~ road~ lane~ alley~ bridge~ harbour~ harbor~ quay~ pier~ dock~ boat~ ship~ ferry ferries train~ river~ lake~ sea shore~ beach~ field~ forest~ wood woods hill~ valley~ town~ village~ city cities ceiling~ floor~ floorboard~ wall~ corner~ roof~ threshold",
  time: "dawn daybreak sunrise morning~ noon midday afternoon~ evening~ dusk sunset nightfall night~ midnight today tonight yesterday tomorrow minute~ hour~ day~ week~ month~ year~ winter~ summer~ spring autumn january february april june july august september october november december monday~ tuesday~ wednesday~ thursday~ friday~ saturday~ sunday~ late early o'clock",
  tension:
    "want~ need~ refuse~ refusing afraid fear~ scared threat~ threaten~ danger~ dangerous risk~ risking trap~ trapped trapping escape~ escaping must mustn't couldn't can't wouldn't daren't dared deadline~ block~ lose loses lost losing wait~ hide hides hid hidden hiding secret~ lie lies lied lying swore promise~ promising warn~ beg begs begged begging urgent desperate desperately",
};

const escaped = (word: string) =>
  word.replace(/[-']/g, (c) => (c === "'" ? "[’']" : "-"));
const formed = (word: string) =>
  word.endsWith("e~")
    ? `${escaped(word.slice(0, -2))}(?:e|es|ed|ing)`
    : word.endsWith("~")
      ? `${escaped(word.slice(0, -1))}(?:e?s|ed|ing)?`
      : escaped(word);
const EVERY = Object.fromEntries(
  SENSES.map((sense) => [
    sense,
    new RegExp(
      `(?<![\\p{L}’'-])(?:${WORDS[sense].split(" ").map(formed).join("|")}${sense === "place" ? `|(?:${SET_NOUNS.map(escaped).join("|")})s?` : ""})(?![\\p{L}])`,
      "giu",
    ),
  ]),
) as Record<SetSense, RegExp>;

/** One word or two, on a line of the scene. */
export interface Given {
  line: number;
  from: number;
  to: number;
}

const found = new WeakMap<
  readonly PageLine[],
  Record<SetSense, readonly Given[]>
>();

export function givenTo(
  lines: readonly PageLine[],
): Record<SetSense, readonly Given[]> {
  const known = found.get(lines);
  if (known) return known;
  const given = {} as Record<SetSense, readonly Given[]>;
  for (const sense of SENSES)
    given[sense] = lines.flatMap(({ n, text }) => {
      const hours = sense === "time" ? hoursIn(text) : [];
      return [
        ...hours.map(({ from, to }) => ({ line: n, from, to })),
        ...[...text.matchAll(EVERY[sense])]
          .map((word) => ({
            line: n,
            from: word.index,
            to: word.index + word[0].length,
          }))
          .filter(
            (word) =>
              !hours.some(({ from, to }) => word.from < to && word.to > from),
          ),
      ];
    });
  found.set(lines, given);
  return given;
}

/** Every idea the old bench took, and a few more. */
export const MOST_IDEAS = 24;
export const LONGEST_IDEA = 600;

export const withIdea = (scene: SetScene, idea: SetIdea): SetScene => ({
  ...scene,
  ideas: [...scene.ideas, idea],
  updatedAt: Date.now(),
});

/** One kept in the old Scene bench stays there, and is no longer shown. */
export const withoutIdea = (scene: SetScene, id: string): SetScene => ({
  ...scene,
  ideas: scene.ideas.filter((idea) => idea.id !== id),
  left: scene.ideas.some((idea) => idea.id === id)
    ? scene.left
    : [...scene.left, `idea|${id}`],
  updatedAt: Date.now(),
});
