/**
 * The Crow's Harvest, as it is told: what each chapter (sim/defs/crow.ts)
 * says before it opens, while it is played and when it ends. The sim knows
 * only a line's number; the words are here, by mission key.
 *
 * Jinpachi, called the Crow, tells it. He is a rice thief who ends up with a
 * village to keep, and he finds most of it funnier than it was.
 */

export interface StoryLine {
  /** Who says it. */
  who: string;
  text: string;
}

export interface ChapterStory {
  /** Where and when, under the chapter's number. */
  place: string;
  /** One character, pressed in vermilion on the chapter's plate. */
  seal: string;
  /** What the seal says, for whoever cannot read it. */
  sealMeaning: string;
  /** The Crow, before the chapter. */
  intro: readonly string[];
  /** By the number the mission's script gives (sim/defs/missions.ts). */
  lines: readonly StoryLine[];
  /** The Crow, after it is won. */
  won: readonly string[];
  /** And after it is lost. */
  lost: string;
}

const CROW = 'Jinpachi';
const TSUNA = 'O-Tsuna';
const KANE = 'Granny O-Kane';

export const CROW_STORY: Readonly<Record<string, ChapterStory>> = {
  'crow-raid': {
    place: 'Kurose, at harvest',
    seal: '盗',
    sealMeaning: 'theft',
    intro: [
      'They call me the Crow because I come at harvest and leave nothing behind that shines. Fourteen of us winter in the hills above Kurose, and not one of us has ever planted a thing.',
      'Tonight the lord’s riders are away at the hunt and the granaries are full to the rafters. O-Tsuna has counted the guards twice. I have counted the sacks.',
    ],
    lines: [
      {
        who: TSUNA,
        text: 'Two granaries, out by the paddies. The fort wakes the moment we are seen. Quick hands, Crow.',
      },
      {
        who: TSUNA,
        text: 'Horses on the north road. The hunt is back early.',
      },
      {
        who: CROW,
        text: 'More riders. What is on your backs is what we came for: we are leaving.',
      },
    ],
    won: [
      'Forty sacks, two to a back, and half a night’s walk. In the hideout they sang until morning.',
      'An old woman had stood on the paddy dike the whole time and never run. “Thieves,” she said as I passed her, “always think rice comes from granaries.” I laughed. It was a good line. It kept me awake for a week.',
    ],
    lost: 'The riders left what remained of the band along the north road. The crows had the rest, which somebody must have found funny.',
  },
  'crow-hollow': {
    place: 'The hollow, in the snow',
    seal: '冬',
    sealMeaning: 'winter',
    intro: [
      'Stolen rice has one fault: it can be eaten only once. Forty sacks had looked like a great deal on fourteen backs. By midwinter they were going down, and Kurose, with its granaries empty, could not be robbed a second time.',
      'So I did the thing no crow does. I looked at the frozen hollow below the hideout and asked what it would take to grow rice in it. “A farmer,” said O-Tsuna. We did not have one. We had me.',
    ],
    lines: [
      {
        who: TSUNA,
        text: 'Paddies want wet, flat ground, and they must be dug before spring is out. In this snow everything takes longer. Start today.',
      },
      {
        who: KANE,
        text: 'You emptied our granaries, so here we are. Six mouths. We also know which end of a seedling goes down, which is more than can be said for you.',
      },
      {
        who: KANE,
        text: 'Four more from Kurose. Do not look at me like that, Crow. You invited them yourself, last autumn.',
      },
      {
        who: CROW,
        text: 'The lord’s collector comes when the reaping ends. Twenty rice, or nine men to ask why not.',
      },
      {
        who: 'The collector',
        text: 'Twenty, and honestly measured. Lord Uesaka did not know he had a village here. He does now, and he comes every autumn.',
      },
      {
        who: 'The collector',
        text: 'Short. Then we shall measure it out ourselves.',
      },
    ],
    won: [
      'The thaw came and there was still rice in the store. I had not stolen a grain of it, and I found I counted it more carefully than I had ever counted loot.',
      'O-Tsuna left with the first warm wind, and nine of the band with her. “You have gone soft as a paddy, Crow,” she said. She was not wrong, and she took the good spears.',
    ],
    lost: 'The hollow went back to reeds. It had been a bad place for a village, and it made a worse one for a grave.',
  },
  'crow-pass': {
    place: 'Under the pass, before the snow',
    seal: '雪',
    sealMeaning: 'snow',
    intro: [
      'Pay a lord or fight him, he learns the same thing: where you live. Uesaka has decided the hollow is his, and that it wants a steward, a garrison and a headman who is not me.',
      'His men have to come over the mountain, and an army on the wrong side of a pass when the snow falls is an army that goes hungry. I do not have to beat them. I have to be here still when it snows.',
    ],
    lines: [
      {
        who: KANE,
        text: 'They will come down by the fort. Give a spear to anyone with two hands, Crow. I would take one myself, but somebody has to mind the rice. I know what happens to a granary nobody is minding.',
      },
      {
        who: CROW,
        text: 'The first of them over the pass. Foot soldiers, and not many. He is finding out what we have.',
      },
      {
        who: KANE,
        text: 'Horsemen with them now. Spears set in the ground, the way I have watched you do it to ours.',
      },
      {
        who: CROW,
        text: 'All he has left, and all at once. The sky has gone the colour of old iron. Hold.',
      },
      {who: KANE, text: 'Smell that? Snow by nightfall.'},
    ],
    won: [
      'It snowed for three days. On the fourth a rider came down the mountain alone, on foot, leading his horse, with a letter.',
      'Lord Uesaka wrote that a man who could hold a pass was worth more to him as a headman than as a head. He enclosed a tax roll. I had been promoted to the thing I used to rob.',
    ],
    lost: 'They put a steward in the hollow. I am told he is fair, and that the rice does well. Nobody thought to tell the crows.',
  },
  'crow-hinoki': {
    place: 'Hinoki, across the plain',
    seal: '誓',
    sealMeaning: 'oath',
    intro: [
      'A headman has duties, and Uesaka’s first was this: the village of Hinoki, across the plain, has paid no tax in living memory. Bring it in. He added, kindly, that he had no use for ashes.',
      'Hinoki will swear to nobody weaker than itself, and to nobody hungrier. Neither would I. Meanwhile somebody else has noticed its harvest, and mine. I know their tracks. I taught them to walk that way, and to come back down it with two sacks each.',
    ],
    lines: [
      {
        who: 'Gonroku of Hinoki',
        text: 'We know who you are, Crow. Stand your men where you like. We shall believe in your protection when we meet somebody it has protected.',
      },
      {
        who: KANE,
        text: 'Count Hinoki’s spears, then have three times as many and one over. Villages can count.',
      },
      {
        who: CROW,
        text: 'Spears on the west road, coming down on Hinoki. They walk like my band. They are my band.',
      },
      {
        who: TSUNA,
        text: 'Nothing owed between us, Crow. But a full store and a soft headman? You taught me that one yourself. East road, empty-handed, and home with two sacks a back. Mind your own door.',
      },
    ],
    won: [
      'Gonroku came across the plain at the end of winter with the whole village behind him, and swore his oath as though he were doing me a favour. He was.',
      'That night O-Kane poured the sake. “Now you have two villages to lose,” she said. “That is called being rich.”',
    ],
    lost: 'I could not keep Hinoki standing and my own rice in its store, and O-Tsuna had only ever needed me to lose one of them. Lord Uesaka had said he had no use for ashes. It turned out he had none for the headman either.',
  },
  'crow-harvest': {
    place: 'Kurose again, in summer',
    seal: '稔',
    sealMeaning: 'the ripening',
    intro: [
      'Uesaka gave me Kurose. He thought it a reward. O-Kane thought it the funniest thing she had ever heard, and walked me round its two granaries the way you show a dog what it did.',
      'O-Tsuna’s band winters in my old hideout, over the mountain, and keeps its rice in the store I once filled. Every autumn, when the granaries fill, they will come down the way I came down. I know exactly how it is done. I have never once had to stop it.',
    ],
    lines: [
      {
        who: KANE,
        text: 'Summer. The rice stands a season from the sickle. So do they.',
      },
      {
        who: KANE,
        text: 'There, by the paddies: men at the granary doors, two sacks to a back. Now you know what it looks like from this side.',
      },
      {
        who: TSUNA,
        text: 'Still guarding other people’s rice, Crow? Oh. I see. It is yours. That is so much worse.',
      },
    ],
    won: [
      'We broke the camp in the hills before the snow. O-Tsuna was not in it. I did not look very hard.',
      'At the next harvest I caught a boy at the east granary with a sack as big as himself: eleven years old and thin as a rake. He looked at me the way I once looked at an old woman on a paddy dike.',
      '“Thieves,” I told him, “always think rice comes from granaries.” Then I gave him a sickle. The reaping starts at dawn. He is slower than I was, but he is learning.',
    ],
    lost: 'They carried it off sack by sack, the way I taught them. O-Kane says a village can live through one empty winter; she has done it before. She does not let me forget whose doing that was.',
  },
};

export function storyOf(missionKey: string | undefined): ChapterStory | null {
  return (missionKey && CROW_STORY[missionKey]) || null;
}

export function storyLine(
  missionKey: string | undefined,
  line: number,
): StoryLine | null {
  return storyOf(missionKey)?.lines[line] ?? null;
}
