/**
 * Every sound in the game, as one list: the engine plays from it and the
 * audition page (dev/sounds.html) shows all of it. To change how something
 * sounds, change its `make`; to change how loud it is beside the others, its
 * `level`.
 */
import {noise, pluck, ring, tone, type Voice} from './synth.ts';

/** What a sound shares its limit of voices with (limiter.ts). */
export type SoundGroup = 'work' | 'combat' | 'notice' | 'nature';

export interface SoundDef {
  id: string;
  name: string;
  /** When the game plays it, for the audition page. */
  when: string;
  group: SoundGroup;
  level: number;
  /** How long it takes to die away, in seconds. */
  seconds: number;
  /** The most of this one sounding at once, and the least seconds between
   * two starts. */
  atOnce: number;
  gap: number;
  make(v: Voice): void;
}

/** A number within `spread` of 1: nothing is struck twice the same. */
function near(v: Voice, spread = 0.08): number {
  return 1 + (v.random() * 2 - 1) * spread;
}

/** A skin drum, low and round. */
function drum(v: Voice, delay: number, gain: number, pitch = 1): void {
  tone(v, {delay, freq: 120 * pitch, to: 52 * pitch, gain, decay: 0.55});
  tone(v, {
    delay,
    freq: 190 * pitch,
    to: 95 * pitch,
    gain: gain * 0.35,
    decay: 0.18,
  });
  noise(v, {
    delay,
    gain: gain * 0.5,
    decay: 0.09,
    filter: {type: 'lowpass', freq: 900, to: 200},
  });
}

/** Two blocks of hard wood struck together. */
function clack(v: Voice, delay: number, gain: number, pitch = 1): void {
  ring(v, {
    delay,
    freq: 1150 * pitch,
    gain,
    decay: 0.11,
    partials: [
      [1, 1, 1],
      [2.31, 0.45, 0.6],
      [3.9, 0.2, 0.35],
    ],
  });
  noise(v, {
    delay,
    gain: gain * 0.6,
    decay: 0.025,
    filter: {type: 'bandpass', freq: 2600 * pitch, q: 1.5},
  });
}

// The yo scale on D, the open scale of much Japanese folk music.
const D4 = 293.66;
const E4 = 329.63;
const G4 = 392;
const A4 = 440;
const B4 = 493.88;
const D5 = 587.33;
const E5 = 659.25;

function phrase(
  v: Voice,
  notes: readonly (readonly [delay: number, freq: number])[],
  gain: number,
  seconds = 1.4,
): void {
  for (const [delay, freq] of notes) pluck(v, {delay, freq, gain, seconds});
}

/** Metal on metal: a spray of partials and the knock under them. */
function steel(v: Voice, base: number, gain: number, decay: number): void {
  ring(v, {
    freq: base,
    gain,
    decay,
    partials: [
      [1, 1, 1],
      [1.47, 0.7, 0.8],
      [2.09, 0.55, 0.6],
      [2.93, 0.4, 0.45],
      [4.17, 0.25, 0.3],
    ],
  });
}

export const SOUNDS = [
  // ——— Work near the camera ———
  {
    id: 'chop',
    name: 'Axe on wood',
    when: 'A woodcutter at work in view',
    group: 'work',
    level: 0.5,
    seconds: 0.25,
    atOnce: 3,
    gap: 0.09,
    make(v) {
      const p = near(v, 0.14);
      noise(v, {
        gain: 0.9,
        decay: 0.07,
        filter: {type: 'bandpass', freq: 950 * p, q: 1.1},
      });
      tone(v, {
        type: 'triangle',
        freq: 190 * p,
        to: 90 * p,
        gain: 0.7,
        decay: 0.14,
      });
      noise(v, {
        gain: 0.35,
        decay: 0.015,
        filter: {type: 'highpass', freq: 3200},
      });
    },
  },
  {
    id: 'hammer',
    name: 'Mallet on timber',
    when: 'A builder at work on a site in view',
    group: 'work',
    level: 0.4,
    seconds: 0.45,
    atOnce: 3,
    gap: 0.1,
    make(v) {
      const p = near(v, 0.12);
      const blows = v.random() < 0.5 ? 2 : 1;
      for (let n = 0; n < blows; n++) {
        const delay = n * 0.21;
        tone(v, {
          delay,
          type: 'triangle',
          freq: 520 * p,
          to: 330 * p,
          gain: 0.7,
          decay: 0.07,
        });
        noise(v, {
          delay,
          gain: 0.5,
          decay: 0.03,
          filter: {type: 'bandpass', freq: 1900 * p, q: 1.4},
        });
        tone(v, {delay, freq: 150 * p, to: 90, gain: 0.4, decay: 0.09});
      }
    },
  },
  {
    id: 'pick',
    name: 'Pick on stone',
    when: 'A quarry worker at work in view',
    group: 'work',
    level: 0.3,
    seconds: 0.3,
    atOnce: 3,
    gap: 0.09,
    make(v) {
      const p = near(v, 0.12);
      ring(v, {
        freq: 1750 * p,
        gain: 0.35,
        decay: 0.12,
        partials: [
          [1, 1, 1],
          [1.53, 0.6, 0.6],
          [2.41, 0.35, 0.4],
        ],
      });
      noise(v, {
        gain: 0.7,
        decay: 0.045,
        filter: {type: 'highpass', freq: 2400 * p},
      });
      tone(v, {freq: 210 * p, to: 110, gain: 0.5, decay: 0.07});
      // A chip or two falling away.
      noise(v, {
        delay: 0.09 + v.random() * 0.07,
        gain: 0.18,
        decay: 0.03,
        filter: {type: 'bandpass', freq: 3800, q: 3},
      });
    },
  },
  {
    id: 'dig',
    name: 'Spade in earth',
    when: 'A forester or digger at work in view',
    group: 'work',
    level: 0.45,
    seconds: 0.45,
    atOnce: 2,
    gap: 0.15,
    make(v) {
      const p = near(v, 0.15);
      noise(v, {
        gain: 0.7,
        attack: 0.025,
        decay: 0.14,
        filter: {type: 'lowpass', freq: 1300 * p, to: 400},
      });
      noise(v, {
        delay: 0.22,
        gain: 0.35,
        attack: 0.02,
        decay: 0.16,
        filter: {type: 'bandpass', freq: 1700 * p, q: 0.8},
      });
    },
  },
  {
    id: 'rustle',
    name: 'Stalks and leaves',
    when: 'A rice or tea farmer at work in view',
    group: 'work',
    level: 0.22,
    seconds: 0.45,
    atOnce: 2,
    gap: 0.18,
    make(v) {
      const p = near(v, 0.2);
      noise(v, {
        gain: 0.8,
        attack: 0.1,
        decay: 0.22,
        filter: {type: 'bandpass', freq: 4200 * p, to: 2300 * p, q: 0.9},
      });
    },
  },
  {
    id: 'splash',
    name: 'Net in water',
    when: 'A fisher at work in view',
    group: 'work',
    level: 0.35,
    seconds: 0.6,
    atOnce: 2,
    gap: 0.3,
    make(v) {
      const p = near(v, 0.2);
      noise(v, {
        gain: 0.7,
        attack: 0.015,
        decay: 0.35,
        filter: {type: 'bandpass', freq: 1500 * p, to: 500, q: 0.8},
      });
      for (let n = 0; n < 3; n++) {
        const f = (420 + v.random() * 500) * p;
        tone(v, {
          delay: 0.12 + n * 0.09 + v.random() * 0.04,
          freq: f,
          to: f * 1.8,
          gain: 0.18,
          decay: 0.05,
        });
      }
    },
  },
  {
    id: 'anvil',
    name: 'Hammer on anvil',
    when: 'A smith or swordsmith at work in view',
    group: 'work',
    level: 0.18,
    seconds: 0.7,
    atOnce: 2,
    gap: 0.15,
    make(v) {
      steel(v, 1040 * near(v, 0.04), 0.5, 0.55);
      noise(v, {
        gain: 0.4,
        decay: 0.02,
        filter: {type: 'highpass', freq: 2800},
      });
    },
  },
  {
    id: 'coins',
    name: 'Coins',
    when: 'A merchant trading in view',
    group: 'work',
    level: 0.14,
    seconds: 0.45,
    atOnce: 1,
    gap: 0.6,
    make(v) {
      for (let n = 0; n < 4; n++) {
        ring(v, {
          delay: n * 0.055 + v.random() * 0.025,
          freq: 3300 + v.random() * 1500,
          gain: 0.35,
          decay: 0.16,
          partials: [
            [1, 1, 1],
            [1.62, 0.4, 0.6],
          ],
        });
      }
    },
  },

  // ——— Buildings ———
  {
    id: 'placed',
    name: 'Building placed',
    when: 'You set down a building site',
    group: 'notice',
    level: 0.55,
    seconds: 0.7,
    atOnce: 1,
    gap: 0.12,
    make(v) {
      drum(v, 0, 0.55, 1.35);
      clack(v, 0.02, 0.35, 0.75);
      clack(v, 0.17, 0.25, 0.82);
    },
  },
  {
    id: 'completed',
    name: 'Building completed',
    when: 'One of your buildings is finished',
    group: 'notice',
    level: 0.5,
    seconds: 1.8,
    atOnce: 2,
    gap: 0.5,
    make(v) {
      clack(v, 0, 0.2);
      phrase(
        v,
        [
          [0.06, D4],
          [0.2, A4],
          [0.34, D5],
        ],
        0.6,
      );
    },
  },
  {
    id: 'collapse',
    name: 'Building falls',
    when: 'A building in view is destroyed or pulled down',
    group: 'combat',
    level: 0.6,
    seconds: 1.8,
    atOnce: 2,
    gap: 0.25,
    make(v) {
      noise(v, {
        gain: 0.8,
        attack: 0.04,
        hold: 0.2,
        decay: 1.3,
        filter: {type: 'lowpass', freq: 1400, to: 120},
      });
      for (let n = 0; n < 9; n++) {
        const delay = v.random() * 0.75;
        noise(v, {
          delay,
          gain: 0.5 * (1 - delay),
          decay: 0.05,
          filter: {type: 'bandpass', freq: 500 + v.random() * 1600, q: 2},
        });
      }
      drum(v, 0.05, 0.6, 0.7);
    },
  },

  // ——— Combat ———
  {
    id: 'sword',
    name: 'Sword blows',
    when: 'A samurai fighting in view',
    group: 'combat',
    level: 0.26,
    seconds: 0.45,
    atOnce: 3,
    gap: 0.07,
    make(v) {
      steel(v, 1450 * near(v, 0.22), 0.4, 0.28);
      noise(v, {
        gain: 0.6,
        decay: 0.035,
        filter: {type: 'highpass', freq: 3000},
      });
    },
  },
  {
    id: 'spear',
    name: 'Spear blows',
    when: 'Ashigaru and others fighting in view',
    group: 'combat',
    level: 0.38,
    seconds: 0.35,
    atOnce: 3,
    gap: 0.07,
    make(v) {
      const p = near(v, 0.2);
      noise(v, {
        gain: 0.45,
        attack: 0.04,
        decay: 0.07,
        filter: {type: 'bandpass', freq: 800 * p, to: 2200 * p, q: 1.2},
      });
      tone(v, {
        delay: 0.07,
        type: 'triangle',
        freq: 260 * p,
        to: 130,
        gain: 0.6,
        decay: 0.09,
      });
      noise(v, {
        delay: 0.07,
        gain: 0.55,
        decay: 0.05,
        filter: {type: 'bandpass', freq: 1200 * p, q: 1.6},
      });
      if (v.random() < 0.3) steel(v, 2100 * p, 0.12, 0.12);
    },
  },
  {
    id: 'musket',
    name: 'Matchlock shot',
    when: 'A musketeer fires in view',
    group: 'combat',
    level: 0.55,
    seconds: 1,
    atOnce: 4,
    gap: 0.04,
    make(v) {
      const p = near(v, 0.15);
      noise(v, {
        gain: 1,
        decay: 0.09,
        filter: {type: 'lowpass', freq: 7000 * p, to: 1500},
      });
      noise(v, {
        delay: 0.01,
        gain: 0.55,
        decay: 0.7,
        filter: {type: 'lowpass', freq: 1100 * p, to: 130},
      });
      tone(v, {freq: 140 * p, to: 38, gain: 0.8, decay: 0.28});
    },
  },
  {
    id: 'fall',
    name: 'Someone falls',
    when: 'A person in view dies',
    group: 'combat',
    level: 0.4,
    seconds: 0.5,
    atOnce: 2,
    gap: 0.15,
    make(v) {
      const p = near(v, 0.2);
      tone(v, {freq: 120 * p, to: 48, gain: 0.75, decay: 0.2});
      noise(v, {
        gain: 0.45,
        decay: 0.12,
        filter: {type: 'lowpass', freq: 600 * p},
      });
      noise(v, {
        delay: 0.12,
        gain: 0.2,
        decay: 0.15,
        filter: {type: 'bandpass', freq: 900, q: 0.8},
      });
    },
  },

  // ——— Alerts and news ———
  {
    id: 'attack',
    name: 'Alarm: under attack',
    when: 'Enemy soldiers are attacking (conch shell and war drum)',
    group: 'notice',
    level: 0.5,
    seconds: 2.2,
    atOnce: 1,
    gap: 8,
    make(v) {
      drum(v, 0, 0.8);
      drum(v, 0.24, 0.65);
      // The war conch: a buzzing note that lifts into place.
      for (const [freq, gain] of [
        [233, 0.22],
        [235.2, 0.18],
        [466, 0.06],
      ] as const) {
        tone(v, {
          delay: 0.3,
          type: 'sawtooth',
          freq: freq * 0.9,
          to: freq,
          gain,
          attack: 0.18,
          hold: 0.85,
          decay: 0.6,
          vibrato: {rate: 5.2, depth: 3},
          filter: {type: 'lowpass', freq: 600, to: 1300, q: 3},
        });
      }
    },
  },
  {
    id: 'lost',
    name: 'Alarm: building lost',
    when: 'An enemy or the weather destroys one of your buildings',
    group: 'notice',
    level: 0.55,
    seconds: 1.4,
    atOnce: 1,
    gap: 3,
    make(v) {
      drum(v, 0, 0.8, 0.85);
      drum(v, 0.38, 0.8, 0.7);
    },
  },
  {
    id: 'stuck',
    name: 'Notice: something stands idle',
    when: 'A building is idle or its goods are not collected',
    group: 'notice',
    level: 0.3,
    seconds: 0.4,
    atOnce: 1,
    gap: 12,
    make(v) {
      clack(v, 0, 0.6, 0.9);
      clack(v, 0.14, 0.45, 0.75);
    },
  },
  {
    id: 'famine',
    name: 'Notice: famine',
    when: 'No rice left for the headquarters',
    group: 'notice',
    level: 0.4,
    seconds: 2,
    atOnce: 1,
    gap: 30,
    make(v) {
      phrase(
        v,
        [
          [0, E4],
          [0.35, D4],
        ],
        0.65,
        1.6,
      );
      tone(v, {freq: 73.4, gain: 0.25, attack: 0.1, decay: 1.5});
    },
  },
  {
    id: 'typhoon',
    name: 'Warning: typhoon',
    when: 'A typhoon is announced',
    group: 'notice',
    level: 0.5,
    seconds: 2.8,
    atOnce: 1,
    gap: 10,
    make(v) {
      noise(v, {
        gain: 0.55,
        attack: 1.2,
        decay: 1.4,
        filter: {type: 'bandpass', freq: 260, to: 900, q: 3},
      });
      noise(v, {
        delay: 0.4,
        gain: 0.25,
        attack: 1,
        decay: 1.2,
        filter: {type: 'bandpass', freq: 700, to: 400, q: 5},
      });
      for (let n = 0; n < 4; n++) drum(v, n * 0.22, 0.35 + n * 0.1, 0.9);
    },
  },
  {
    id: 'offer',
    name: 'News: a choice waits',
    when: 'Policies open to you, a lord offers submission, or the story goes on',
    group: 'notice',
    level: 0.4,
    seconds: 1.6,
    atOnce: 1,
    gap: 1,
    make(v) {
      phrase(
        v,
        [
          [0, B4],
          [0.16, G4],
          [0.32, E5],
        ],
        0.55,
      );
    },
  },
  {
    id: 'tier',
    name: 'News: a new tier',
    when: 'Your town reaches a new tier',
    group: 'notice',
    level: 0.5,
    seconds: 2.4,
    atOnce: 1,
    gap: 1,
    make(v) {
      drum(v, 0, 0.45);
      phrase(
        v,
        [
          [0.08, D4],
          [0.18, E4],
          [0.28, G4],
          [0.38, A4],
          [0.48, B4],
          [0.62, D5],
        ],
        0.5,
        1.7,
      );
    },
  },
  {
    id: 'ceremony',
    name: 'News: tea ceremony',
    when: 'A tea house holds a ceremony',
    group: 'notice',
    level: 0.3,
    seconds: 3.2,
    atOnce: 1,
    gap: 2,
    make(v) {
      // A singing bowl: two near pitches beating against each other.
      ring(v, {
        freq: 528,
        gain: 0.4,
        decay: 3,
        attack: 0.01,
        partials: [
          [1, 1, 1],
          [1.004, 0.8, 1],
          [2.71, 0.3, 0.55],
          [5.13, 0.1, 0.3],
        ],
      });
    },
  },
  {
    id: 'bell',
    name: 'News: the temple bell',
    when: 'A prestige countdown begins',
    group: 'notice',
    level: 0.5,
    seconds: 4.5,
    atOnce: 1,
    gap: 3,
    make(v) {
      ring(v, {
        freq: 98,
        gain: 0.4,
        decay: 4.2,
        attack: 0.006,
        partials: [
          [1, 1, 1],
          [1.006, 0.7, 0.95],
          [2.01, 0.7, 0.7],
          [2.43, 0.5, 0.55],
          [3.01, 0.35, 0.45],
          [4.17, 0.25, 0.3],
          [5.43, 0.12, 0.2],
        ],
      });
      noise(v, {gain: 0.3, decay: 0.12, filter: {type: 'lowpass', freq: 700}});
    },
  },
  {
    id: 'rivalOut',
    name: 'News: a rival falls',
    when: 'Another seat is out of the match',
    group: 'notice',
    level: 0.45,
    seconds: 1.8,
    atOnce: 1,
    gap: 1,
    make(v) {
      drum(v, 0, 0.6);
      clack(v, 0.2, 0.3);
      phrase(
        v,
        [
          [0.3, A4],
          [0.45, D4],
        ],
        0.5,
      );
    },
  },
  {
    id: 'season',
    name: 'News: a new season',
    when: 'The season turns',
    group: 'notice',
    level: 0.25,
    seconds: 2,
    atOnce: 1,
    gap: 5,
    make(v) {
      phrase(
        v,
        [
          [0, G4],
          [0.4, D5],
        ],
        0.6,
        1.5,
      );
    },
  },
  {
    id: 'victory',
    name: 'Victory',
    when: 'You win the match',
    group: 'notice',
    level: 0.55,
    seconds: 3.4,
    atOnce: 1,
    gap: 5,
    make(v) {
      for (const [delay, gain] of [
        [0, 0.6],
        [0.28, 0.4],
        [0.42, 0.4],
        [0.56, 0.75],
      ] as const) {
        drum(v, delay, gain);
      }
      phrase(
        v,
        [
          [0.6, D4],
          [0.72, G4],
          [0.84, A4],
          [0.96, D5],
          [1.3, E5],
          [1.46, D5],
          [1.46, A4],
          [1.46, D4],
        ],
        0.45,
        1.9,
      );
    },
  },
  {
    id: 'defeat',
    name: 'Defeat',
    when: 'You lose, or nobody wins',
    group: 'notice',
    level: 0.5,
    seconds: 3.6,
    atOnce: 1,
    gap: 5,
    make(v) {
      drum(v, 0, 0.7, 0.75);
      drum(v, 1.3, 0.45, 0.65);
      phrase(
        v,
        [
          [0.2, A4 / 2],
          [0.65, G4 / 2],
          [1.1, E4 / 2],
          [1.7, D4 / 2],
        ],
        0.7,
        1.9,
      );
    },
  },

  // ——— Nature ———
  {
    id: 'bird',
    name: 'Bird',
    when: 'Now and then in spring and summer, near woods',
    group: 'nature',
    level: 0.07,
    seconds: 0.9,
    atOnce: 1,
    gap: 1.5,
    make(v) {
      const base = 2300 + v.random() * 1500;
      const notes = 2 + Math.floor(v.random() * 4);
      const rising = v.random() < 0.5;
      for (let n = 0; n < notes; n++) {
        const f = base * (1 + n * (rising ? 0.05 : -0.035));
        tone(v, {
          delay: n * 0.13,
          freq: f,
          to: f * (rising ? 1.22 : 0.82),
          gain: 0.6,
          attack: 0.015,
          decay: 0.07,
        });
      }
    },
  },
  {
    id: 'cricket',
    name: 'Bell cricket',
    when: 'Now and then in autumn',
    group: 'nature',
    level: 0.04,
    seconds: 1.2,
    atOnce: 1,
    gap: 1,
    make(v) {
      const f = 3900 + v.random() * 500;
      for (let n = 0; n < 14; n++) {
        tone(v, {
          delay: n * 0.065,
          freq: f,
          gain: 0.5,
          attack: 0.008,
          decay: 0.035,
        });
      }
    },
  },
] as const satisfies readonly SoundDef[];

export type SoundId = (typeof SOUNDS)[number]['id'];

const byId = new Map<string, SoundDef>(SOUNDS.map(s => [s.id, s]));

export function soundDef(id: SoundId): SoundDef {
  return byId.get(id)!;
}
