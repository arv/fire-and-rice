/**
 * One-colour icons for the idle markers, as SVG path data in a 24 × 24 box:
 * one for every good, and a few for the reasons that are not a good.
 * `fill` paths are filled; `line` paths are stroked 2.4 wide with round
 * ends.
 */
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../sim/ids/types.ts';

export interface Icon {
  fill?: string;
  line?: string;
}

const GOOD_ICONS: Record<GoodId, Icon> = {
  [Good.log]: {
    fill: 'M6 8H18A4 4 0 0 1 18 16H6A4 4 0 0 1 6 8ZM6 10.5A1.5 1.5 0 0 0 6 13.5A1.5 1.5 0 0 0 6 10.5Z',
  },
  [Good.stone]: {fill: 'M5 18L3 12L8 6H16L21 11L19 18Z'},
  [Good.charcoal]: {
    fill: 'M3 18L5 13L10 12L12 18ZM11 19L13 11L19 12L21 19ZM8 11L10 5L16 6L15 10L11 9Z',
  },
  [Good.ash]: {
    fill: 'M9 4H15L13.5 7C18 9 20 13 19 17Q18 20 12 20T5 17C4 13 6 9 10.5 7Z',
  },
  [Good.rice]: {
    fill: 'M5 7Q12 3 19 7V17Q12 21 5 17ZM8 6.5V17.8H9.8V6ZM14.2 6V17.8H16V6.5Z',
  },
  [Good.straw]: {
    line: 'M7 4L11 12L7 20M12 4V20M17 4L13 12L17 20',
    fill: 'M8 10.5H16V13.5H8Z',
  },
  [Good.fish]: {
    fill: 'M3 12Q9 4 16 12Q9 20 3 12ZM15 12L21 7V17ZM7 9.8A1.3 1.3 0 1 0 7 12.4A1.3 1.3 0 1 0 7 9.8Z',
  },
  [Good.ironSand]: {
    fill: 'M2 19L12 7L22 19ZM11 3H13V5H11ZM7 6H9V8H7ZM15 6H17V8H15Z',
  },
  [Good.sulfur]: {
    fill: 'M3 20L11 9L19 20ZM17 3C20 7 16 8 18 12C14 10 14 6 17 3Z',
  },
  [Good.pigIron]: {
    fill: 'M7 6H17L19 11H5ZM3 13H11L12 19H2ZM13 13H21L22 19H12Z',
  },
  [Good.steel]: {
    fill: 'M6 10H18L22 18H2ZM12 2L13 6L17 7L13 8L12 11L11 8L7 7L11 6Z',
  },
  [Good.axe]: {line: 'M6 21L16 6', fill: 'M12 4Q19 1 22 9L17 12Z'},
  [Good.shovel]: {
    line: 'M17 4L10 13M15 2L20 7',
    fill: 'M7 11L13 16Q11 22 4 21Q3 15 7 11Z',
  },
  [Good.pick]: {line: 'M6 21L15 9M5 6Q15 2 21 14'},
  [Good.sickle]: {line: 'M7 21L10 15M10 15C22 16 22 2 9 4C15 6 17 11 10 15'},
  [Good.net]: {
    line: 'M4 5H20L16 19H8ZM9 5L11 19M15 5L13 19M5 10H19M7 15H17',
  },
  [Good.hammer]: {line: 'M5 21L14 10', fill: 'M9 6L14 2L22 10L17 14Z'},
  [Good.spear]: {line: 'M3 21L16 8', fill: 'M14 6L22 2L18 10L15 9Z'},
  [Good.armour]: {
    fill: 'M5 4H9Q12 7 15 4H19L21 9L18 10V20H6V10L3 9ZM8 12V13.6H16V12ZM8 16V17.6H16V16Z',
  },
  [Good.matchlock]: {
    line: 'M9 13L22 5',
    fill: 'M2 18L9 11L12 14L10 15L11 18L9 19L8 16L5 21Z',
  },
  [Good.sword]: {line: 'M4 20L8 16M5 13L11 19', fill: 'M8 14L19 3H22V6L11 17Z'},
  [Good.horse]: {
    fill: 'M8 21L9 14L4 15L3 11L11 5L11 2L14 4Q21 7 20 14L19 21H14Q16 15 13 13L12 21Z',
  },
  [Good.sake]: {
    fill: 'M10 2H14V6Q16 7 15 9Q20 12 19 17Q18 21 12 21T5 17Q4 12 9 9Q8 7 10 6Z',
  },
  [Good.saltpetre]: {fill: 'M7 20L5 10L8 6L11 10L10 20ZM12 20V6L15 2L18 6V20Z'},
  [Good.gunpowder]: {
    fill: 'M5 9H19V20H5ZM5 13V15H19V13Z',
    line: 'M12 9Q12 4 17 4M19 2V3M21 5H22',
  },
  [Good.tea]: {
    fill: 'M4 11H17V13Q17 20 10.500 20T4 13ZM17 12Q22 12 21 15T16 17Z',
    line: 'M8 7Q6 5 8 3M13 7Q11 5 13 3',
  },
  [Good.coin]: {
    fill: 'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM9.500 9.500H14.500V14.500H9.500Z',
  },
};

/** What a badge shows: a good, or one of these. */
export type IconName = GoodId | 'person' | 'nothingLeft' | 'noWay' | 'paused';

const OTHER_ICONS: Record<Exclude<IconName, GoodId>, Icon> = {
  person: {
    fill: 'M12 3A4.5 4.5 0 1 0 12 12A4.5 4.5 0 1 0 12 3ZM3 22Q3 13 12 13T21 22Z',
  },
  nothingLeft: {
    line: 'M12 3.500A8.500 8.500 0 1 0 12 20.500A8.500 8.500 0 1 0 12 3.500M6 18L18 6',
  },
  noWay: {
    line: 'M7 21L9 15M10 10L11 5M17 21L16 16M15 10L13 5M4 11L20 15',
  },
  paused: {fill: 'M6 4H10.500V20H6ZM13.500 4H18V20H13.500Z'},
};

export function iconOf(name: IconName): Icon {
  return typeof name === 'number' ? GOOD_ICONS[name] : OTHER_ICONS[name];
}

/** The mark in a badge's corner for goods waiting to be taken away. */
export const PICKUP_ARROW = 'M12 3L21 13H16V21H8V13H3Z';
