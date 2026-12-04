/**
 * The Worker: one body, with a look for each trade. A trade is told apart
 * by what is on the head and what is in the hands or on the back, since
 * every body wears the same clothes.
 *
 * Tools are placed from the piece's own shape: which way its handle runs,
 * where the hand grips it and which way its edge faces, then turned to fit
 * the hand of the pose. A blade's edge faces down.
 */
import type {Outfit} from '../../lib/dress.ts';
import type {Surface, Vec3} from '../../recipes/types.ts';
import type {
  BoneName,
  Item,
  Pose,
  UnitRecipe,
} from '../../recipes/unitTypes.ts';

const BODY = 'SK_Chr_Generic_Male_01';

// Poses. Copied rather than imported: units.ts imports this file.

const STAND: Pose = {
  upperarm_l: [0.28, -1, 0],
  lowerarm_l: [0.12, -1, 0.15],
  upperarm_r: [-0.28, -1, 0],
  lowerarm_r: [-0.12, -1, 0.15],
};

/** A tool held out in the right hand. */
const WORK: Pose = {
  ...STAND,
  upperarm_r: [-0.35, -1, 0.15],
  lowerarm_r: [-0.15, -0.25, 1],
};

/** A long handle resting on the right shoulder. */
const SHOULDER: Pose = {
  ...STAND,
  upperarm_r: [-0.3, -1, 0.2],
  lowerarm_r: [0.1, 0.55, 0.8],
};

/** The right hand round something that stands upright. */
const UPRIGHT: Pose = {
  ...STAND,
  upperarm_r: [-0.4, -1, 0.1],
  lowerarm_r: [-0.1, -0.1, 1],
};

/** The gathered net hanging from the right hand, held up before the hip,
 * and the left arm held clear of the creel. */
const NETTING: Pose = {
  ...WORK,
  upperarm_l: [0.55, -1, 0.05],
  lowerarm_l: [0.25, -1, 0.4],
};

/** Something in each hand. */
const BOTH: Pose = {
  ...WORK,
  upperarm_l: [0.35, -1, 0.15],
  lowerarm_l: [-0.1, -0.3, 1],
};

/** A tool over the right shoulder and something in the left hand. */
const SHOULDER_BOTH: Pose = {
  ...SHOULDER,
  upperarm_l: [0.35, -1, 0.15],
  lowerarm_l: [-0.1, -0.3, 1],
};

/** An upright thing in the right hand and something in the left. */
const UPRIGHT_BOTH: Pose = {
  ...UPRIGHT,
  upperarm_l: [0.35, -1, 0.15],
  lowerarm_l: [-0.1, -0.3, 1],
};

/** An upright thing in the left hand, held clear of the body, and something
 * carried before the right hip. */
const UPRIGHT_LEFT: Pose = {
  ...WORK,
  upperarm_l: [0.4, -1, 0.1],
  lowerarm_l: [0.1, -0.1, 1],
};

/** The left hand held out, with something hanging from it. */
const SCALE_OUT: Pose = {
  ...STAND,
  upperarm_l: [0.3, -1, 0.2],
  lowerarm_l: [-0.12, -0.2, 1],
};

/** Something held in front of the belly with both hands. */
const CRADLE: Pose = {
  upperarm_l: [0.25, -1, 0.2],
  lowerarm_l: [-0.45, -0.05, 1],
  upperarm_r: [-0.25, -1, 0.2],
  lowerarm_r: [0.45, -0.05, 1],
};

// Things worn and held.

function piece(
  name: string,
  on: BoneName,
  at: Vec3,
  rest: {rotate?: Vec3; scale?: number; surface?: Surface} = {},
): Item {
  return {piece: name, on, at, ...rest};
}

function block(
  shape: 'box' | 'drum' | 'dome' | 'point',
  surface: Surface,
  on: BoneName,
  at: Vec3,
  size: Vec3,
  rotate: Vec3 = [0, 0, 0],
): Item {
  return {block: shape, surface, on, at, size, rotate};
}

/**
 * A straight stick from one point to another, both measured from the bone's
 * joint. For what the pack has no piece for: nets, wands, rings, straw.
 */
function rod(
  surface: Surface,
  on: BoneName,
  from: Vec3,
  to: Vec3,
  thickness: number,
): Item {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const length = Math.hypot(...d);
  const degrees = 180 / Math.PI;
  return block(
    'drum',
    surface,
    on,
    from,
    [thickness, length, thickness],
    [Math.atan2(d[2], d[1]) * degrees, 0, -Math.asin(d[0] / length) * degrees],
  );
}

/** `n` points round a circle that faces the front, tipped `lean` degrees. */
function circle(
  centre: Vec3,
  radius: number,
  n: number,
  lean = 0,
): readonly Vec3[] {
  const tip = (lean * Math.PI) / 180;
  return Array.from({length: n}, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const up = Math.sin(a) * radius;
    return [
      centre[0] + Math.cos(a) * radius,
      centre[1] + up * Math.cos(tip),
      centre[2] + up * Math.sin(tip),
    ];
  });
}

function ring(
  surface: Surface,
  on: BoneName,
  points: readonly Vec3[],
  thickness: number,
): Item[] {
  return points.map((p, i) =>
    rod(surface, on, p, points[(i + 1) % points.length]!, thickness),
  );
}

// Heads. The top of the skull is 0.22 m above the head joint.

/** A hat of the pack's; `y` is its pivot's height above the head joint. */
function hat(name: string, y: number, scale = 1, surface?: Surface): Item {
  return piece(name, 'head', [0, y, 0.01], {
    scale,
    ...(surface && {surface}),
  });
}

/** The pack's hair is untinted white as exported, so it is painted dark. */
function hair(name: string): Item {
  return piece(name, 'head', [0, 0.05, 0.01], {surface: 'charred'});
}

/** A hat plaited of straw: how wide, how high and how bowed its sides. */
function kasa(
  radius: number,
  height: number,
  bow?: number,
  colour?: number,
  bleached?: boolean,
): Item {
  return {
    wear: {
      kind: 'kasa',
      radius,
      height,
      ...(bow !== undefined && {bow}),
      ...(colour !== undefined && {colour}),
      ...(bleached && {bleached}),
    },
    on: 'head',
    at: [0, 0, 0],
  };
}

/** A cloth tied round the forehead. */
function headband(colour: number): Item {
  return {
    wear: {kind: 'headcloth', colour, band: true},
    on: 'head',
    at: [0, 0, 0],
  };
}

/** A cloth over the whole crown, its ends hanging behind. */
function kerchief(colour: number): Item {
  return {wear: {kind: 'headcloth', colour}, on: 'head', at: [0, 0, 0]};
}

const RED = 0xa8321e;
const WHITE = 0xd6dce6;

/** A lacquered black eboshi cap, `height` tall. */
function eboshi(height: number): Item[] {
  const lean = (-8 * Math.PI) / 180;
  return [
    block(
      'drum',
      'charred',
      'head',
      [0, 0.14, 0.006],
      [0.235, 0.06, 0.262],
      [-8, 0, 0],
    ),
    block(
      'drum',
      'charred',
      'head',
      [0, 0.17, 0.002],
      [0.19, height, 0.2],
      [-8, 0, 0],
    ),
    block(
      'dome',
      'charred',
      'head',
      [
        0,
        0.17 + height * Math.cos(lean) * 0.99,
        0.002 + height * Math.sin(lean) * 0.99,
      ],
      [0.19, 0.11, 0.2],
      [-8, 0, 0],
    ),
  ];
}

/** The two cords that hold a load on the back, over the shoulders. */
function straps(surface: Surface): Item[] {
  // Measured from the spine joint: up from the load, then down the chest.
  const run: readonly (readonly [number, number])[] = [
    [0.1, -0.15],
    [0.17, -0.05],
    [0.15, 0.05],
    [0.05, 0.13],
    [-0.2, 0.17],
  ];
  return [-0.11, 0.11].flatMap(x =>
    run
      .slice(1)
      .map(([y, z], i) =>
        rod(surface, 'spine_03', [x, run[i]![0], run[i]![1]], [x, y, z], 0.026),
      ),
  );
}

function worker(
  key: string,
  name: string,
  pose: Pose,
  outfit: Outfit,
  items: readonly Item[],
  hands?: UnitRecipe['hands'],
): UnitRecipe {
  return {
    key,
    name,
    body: BODY,
    pose,
    outfit,
    items,
    ...(hands && {hands}),
  };
}

/** A load between the two hands, or lying across them. */
const CLASPING = {hand_l: 'clasp', hand_r: 'clasp'} as const;
const BEARING = {hand_l: 'under', hand_r: 'under'} as const;

// Tools in hands.

/**
 * Handle on the shoulder, head behind, edge down. Long tools lie low enough
 * on the shoulder to pass under the hat's brim.
 */
const AXE_ON_SHOULDER = piece(
  'SM_Gen_Wep_Axe_01',
  'hand_r',
  [0.013, 0.078, -0.047],
  {rotate: [171, -85, -128]},
);

const SPADE_ON_SHOULDER = piece(
  'SM_Gen_Wep_Spade_01',
  'hand_r',
  [0.009, 0.253, -0.492],
  {rotate: [113.9, -1.6, 0.3], scale: 0.9},
);

/** Hand on the grip, point of the blade on the ground. */
const SPADE_AT_REST = piece('SM_Gen_Wep_Spade_01', 'hand_r', [0, -0.73, 0.05], {
  scale: 0.95,
});

/** The farm sickle, its inner edge down. */
const SICKLE = piece('SM_Prop_Tool_Sickle_01', 'hand_r', [0, 0.09, 0.14], {
  rotate: [127, 0, 90],
  scale: 0.8,
});

const SMITHS_HAMMER = piece(
  'SM_Prop_Tool_Hammer_02',
  'hand_r',
  [0, 0.03, 0.09],
  {rotate: [127, 0, 90], scale: 1.15},
);

/** A young pine with its roots tied in straw, for planting. */
const SAPLING: readonly Item[] = [
  piece('SM_Gen_Env_Tree_Pine_03', 'hand_l', [0, -0.12, 0.06], {scale: 0.12}),
  block(
    'dome',
    'earth',
    'hand_l',
    [0, -0.14, 0.06],
    [0.17, 0.13, 0.17],
    [180, 0, 0],
  ),
  block('drum', 'straw', 'hand_l', [0, -0.17, 0.06], [0.16, 0.045, 0.16]),
];

/** The priest's purification wand: white paper zigzags on a stick. */
const WAND: readonly Item[] = [
  rod('cutwood', 'hand_r', [0, -0.14, 0.03], [0, 0.36, 0.11], 0.025),
  ...[-1, 1].flatMap(side =>
    [0, 1, 2].map(i =>
      block(
        'box',
        'cloth',
        'hand_r',
        [side * (0.03 + (i % 2) * 0.035), 0.27 - i * 0.075, 0.11],
        [0.055, 0.09, 0.012],
        [0, 0, side * (i % 2 === 0 ? 20 : -20)],
      ),
    ),
  ),
];

/** The monk's ringed staff. */
const MONK_STAFF: readonly Item[] = (() => {
  const top = circle([0, 0.98, 0.05], 0.085, 10);
  return [
    piece('SM_Wep_Staff_02', 'hand_r', [0, -0.06, 0.05], {scale: 0.85}),
    ...ring('straw', 'hand_r', top, 0.022),
    ...ring('straw', 'hand_r', circle([-0.085, 0.93, 0.05], 0.035, 8), 0.012),
    ...ring('straw', 'hand_r', circle([0.085, 0.93, 0.05], 0.035, 8), 0.012),
  ];
})();

/** Prayer beads, from the neck down over the chest. */
const BEADS: readonly Item[] = Array.from({length: 15}, (_, i) => {
  const t = (i - 7) / 7;
  return block(
    'drum',
    'cutwood',
    'spine_03',
    [0.1 * t, 1.19 + 0.27 * t * t - 1.34, 0.172 - 0.12 * t * t + 0.03],
    [0.038, 0.034, 0.038],
    [60, 0, 0],
  );
});

/** The powder miller's two-headed pestle, held upright by its waist in the
 * left hand. Its foot comes first: the clips find it by that. */
const PESTLE: readonly Item[] = [
  rod('cutwood', 'hand_l', [0, -0.5, 0.05], [0, -0.2, 0.05], 0.13),
  rod('cutwood', 'hand_l', [0, -0.2, 0.05], [0, 0.26, 0.05], 0.055),
  rod('cutwood', 'hand_l', [0, 0.26, 0.05], [0, 0.56, 0.05], 0.13),
];

/** The miller's sieve, carried by its near rim before the right hip. */
const SIEVE = piece(
  'SM_Prop_Winnowing_Basket_01',
  'hand_r',
  [0.02, -0.12, 0.25],
  {scale: 0.6},
);

/** The charcoal burner's rake, trailed level in the left hand with its head
 * before him, teeth down. */
const RAKE = piece('SM_Prop_Rake_01', 'hand_l', [0.01, -0.075, -0.2], {
  rotate: [-90, 0, 0],
});

/** A split log for the kiln, in the right hand. */
const LOG = piece('SM_Gen_Env_Log_02', 'hand_r', [0.012, -0.075, 0.02], {
  scale: 0.16,
});

/** The harbour master's signal flag: white with a red band, on a short
 * pole that stands upright in the right hand. */
const SIGNAL_FLAG: readonly Item[] = [
  rod('wood', 'hand_r', [0, -0.3, 0.05], [0, 0.92, 0.05], 0.032),
  block('box', 'cloth', 'hand_r', [-0.2, 0.6, 0.05], [0.38, 0.3, 0.014]),
  block('box', 'vermilion', 'hand_r', [-0.2, 0.7, 0.05], [0.384, 0.09, 0.018]),
];

/** The tally board, lying on the left hand: pale wood, ruled and written
 * on. */
const TALLY_BOARD: readonly Item[] = [
  block('box', 'cutwood', 'hand_l', [0, 0.03, 0.1], [0.19, 0.014, 0.3]),
  ...[-0.05, 0, 0.05].map(x =>
    block('box', 'charred', 'hand_l', [x, 0.044, 0.1], [0.012, 0.003, 0.22]),
  ),
];

/**
 * The merchant's hand scale, hung from the left fist by a loop of cord: a
 * beam across the body, a pan on three cords from its outer end and an iron
 * weight on the inner one.
 */
const HAND_SCALE: readonly Item[] = (() => {
  const beam = -0.13;
  const pan = -0.42;
  const out = 0.24;
  return [
    rod('charred', 'hand_l', [0, 0.02, 0.05], [0, beam, 0.05], 0.014),
    rod('wood', 'hand_l', [-0.24, beam, 0.05], [out + 0.02, beam, 0.05], 0.03),
    ...circle([out, pan, 0.05], 0.1, 3).map(([x, , z]) =>
      rod(
        'charred',
        'hand_l',
        [out, beam, 0.05],
        [x, pan, z + (x - out) * 0.6],
        0.012,
      ),
    ),
    block(
      'dome',
      'straw',
      'hand_l',
      [out, pan + 0.05, 0.05],
      [0.26, 0.06, 0.26],
      [180, 0, 0],
    ),
    rod(
      'charred',
      'hand_l',
      [-0.19, beam, 0.05],
      [-0.19, beam - 0.1, 0.05],
      0.012,
    ),
    block(
      'drum',
      'charred',
      'hand_l',
      [-0.19, beam - 0.18, 0.05],
      [0.07, 0.08, 0.07],
    ),
  ];
})();
/**
 * A bunch of cut rice held by its stalks: the pack's rice plant above the
 * fist, turned three ways so its ears hang all round, and the cut ends below.
 */
const RICE: readonly Item[] = [
  ...[0, 40, 100].map(turn =>
    piece('SM_Env_Rice_01', 'hand_l', [0, 0.035, 0.055], {
      rotate: [0, turn, 0],
      scale: 0.48,
    }),
  ),
  // The stalks below the fist, cut off short.
  ...Array.from({length: 11}, (_, i) => {
    const a = i * 2.4;
    const r = 0.006 + (i % 3) * 0.008;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    return rod(
      'straw',
      'hand_l',
      [x * 2.4, -0.16 - (i % 3) * 0.008, 0.055 + z * 2.4],
      [x, 0.09, 0.055 + z],
      0.012,
    );
  }),
];

const WORKERS: readonly UnitRecipe[] = [
  // Red hat, wooden mallet.
  worker(
    'builder',
    'Builder',
    WORK,
    {hem: 0.7, trousers: 0x87837a, sash: 0x974830},
    [
      kerchief(RED),
      piece('SM_Prop_Mallet_01', 'hand_r', [0, 0.12, 0.14], {
        rotate: [121, 0, 90],
        scale: 0.55,
      }),
    ],
  ),
  // Brown hat, felling axe over the shoulder.
  worker(
    'woodcutter',
    'Woodcutter',
    SHOULDER,
    {
      coat: 'vest',
      hem: 0.72,
      trousers: 0x6e704b,
      sash: 0x885937,
      wraps: 0x7e7b76,
    },
    [kerchief(0x5d3a20), AXE_ON_SHOULDER],
  ),
  // Black hat, the rake and a log for the kiln. The charcoal it makes stands
  // in bales in its yard: none is on its back, where it hid what the arms
  // do.
  worker(
    'charcoalBurner',
    'Charcoal burner',
    STAND,
    {
      trousers: 0x554e49,
      shirt: 0x6b6156,
      sash: 0x5d5650,
      wraps: 0x5c5347,
      skin: 0xa06c4b,
      beard: 'full',
    },
    [kerchief(0x2c2724), RAKE, LOG],
    {hand_l: 'bar', hand_r: 'bar'},
  ),
  // White hat, pick.
  worker(
    'quarryWorker',
    'Quarry worker',
    WORK,
    {
      coat: 'oneSleeve',
      hem: 0.72,
      trousers: 0x938d7d,
      sash: 0x6a543d,
      beard: 'moustache',
    },
    [
      kerchief(WHITE),
      piece('SM_Gen_Wep_Pickaxe_01', 'hand_r', [0, 0.01, 0.08], {
        rotate: [37, -90, 0],
      }),
    ],
  ),
  // Wide pointed straw hat, sickle and a handful of cut rice.
  worker(
    'farmer',
    'Rice farmer',
    BOTH,
    {hem: 0.72, trousers: 0x86827a, sash: 0x6a5a4c},
    [kasa(0.35, 0.2, 0, 0xb4ad9c, true), SICKLE, ...RICE],
  ),
  // Brown layered hat, the cast net gathered in the right hand, and a creel.
  worker(
    'fisher',
    'Fisher',
    NETTING,
    {coat: 'vest', cape: true, hem: 0.74, trousers: 0x7b8783, beard: 'full'},
    [
      kasa(0.29, 0.13, 0.7, 0x80695a, true),
      {net: true, on: 'hand_r', at: [0, 0, 0.07]},
      piece('SM_Prop_Basket_01', 'pelvis', [0.21, -0.3, -0.12], {
        scale: 0.58,
      }),
    ],
  ),
  // Topknot, a tall pack frame with a bolt of red cloth on top, and the hand
  // scale silver is weighed on.
  worker(
    'merchant',
    'Merchant',
    SCALE_OUT,
    {
      hem: 0.46,
      trousers: 0x695753,
      beard: 'moustache',
      sash: 0x9b3c2d,
      collar: 0x6b2a1e,
    },
    [
      hair('SM_Chr_Attach_Hair_08'),
      piece('SM_Chr_Attach_Backpack_01', 'spine_03', [0, 0, 0.02]),
      piece('SM_Prop_Rug_Roll_01', 'spine_03', [0, 0.241, -0.27], {
        rotate: [0, 90, 0],
        scale: 0.5,
        surface: 'vermilion',
      }),
      ...HAND_SCALE,
    ],
  ),
  // Tall black cap and paper wand.
  worker(
    'priest',
    'Priest',
    WORK,
    {
      hem: 0.4,
      trousers: 0xe2dbc9,
      sash: 0xddd5c1,
      shirt: 0xf0e8d4,
      collar: 0xe6dcc4,
      beard: 'chin',
    },
    [...eboshi(0.22), ...WAND],
  ),
  // Straw hat, spade over the shoulder and a sapling.
  worker(
    'forester',
    'Forester',
    SHOULDER_BOTH,
    {beard: 'chin', trousers: 0x5f6a58, sash: 0x5c5248},
    [kasa(0.27, 0.16, 0.1, 0x8f9a86, true), SPADE_ON_SHOULDER, ...SAPLING],
  ),
  // Grey hat, spade, a dark load of sand on the back.
  worker(
    'digger',
    'Iron-sand digger',
    UPRIGHT,
    {coat: 'oneSleeve', hem: 0.74, trousers: 0x786a59, sash: 0x6f6862},
    [
      kasa(0.25, 0.1, 0.6, 0x94989c, true),
      SPADE_AT_REST,
      piece('SM_Gen_Prop_Sack_01', 'spine_03', [0, -0.37, -0.28], {
        scale: 0.85,
        surface: 'mud',
      }),
    ],
  ),
  // Red headband, leather apron, the wooden spade that feeds the furnace.
  worker(
    'smelter',
    'Smelter',
    SHOULDER,
    {
      coat: 'vest',
      hem: 0.74,
      trousers: 0x67594e,
      sash: 0x974830,
      apron: 0x785131,
      skin: 0xb97a52,
    },
    [
      hair('SM_Chr_Attach_Hair_09'),
      headband(RED),
      // Of pale wood, to show against the dark furnace.
      {...SPADE_ON_SHOULDER, surface: 'cutwood'},
    ],
  ),
  // White headband, apron, hammer, and hot iron in the tongs.
  worker(
    'smith',
    'Smith',
    BOTH,
    {
      coat: 'oneSleeve',
      hem: 0.74,
      trousers: 0x73675b,
      sash: 0x483c34,
      apron: 0x835837,
      beard: 'moustache',
    },
    [
      hair('SM_Chr_Attach_Hair_05'),
      headband(WHITE),
      SMITHS_HAMMER,
      piece('SM_Prop_Tool_Tongs_01', 'hand_l', [-0.103, -0.04, 0.23], {
        rotate: [0, -14, 0],
        scale: 0.8,
      }),
      block(
        'box',
        'vermilion',
        'hand_l',
        [-0.153, -0.06, 0.44],
        [0.045, 0.045, 0.19],
        [0, -14, 0],
      ),
    ],
    {hand_l: 'bar'},
  ),
  // White headband, white apron, the long pole the mash is stirred with.
  worker(
    'brewer',
    'Sake brewer',
    UPRIGHT,
    {hem: 0.7, trousers: 0x8c836e, sash: 0x49596b, apron: 0xced4dc},
    [
      headband(WHITE),
      // Its foot on the ground.
      piece('SM_Wep_Staff_01', 'hand_r', [0, 0, 0.05], {scale: 0.85}),
    ],
  ),
  // Tied-back hair, and a hay rake carried head up.
  worker(
    'groom',
    'Groom',
    UPRIGHT,
    {coat: 'vest', hem: 0.72, trousers: 0x8b7857, sash: 0x9b885b},
    [
      hair('SM_Chr_Attach_Hair_05'),
      headband(0x6b4a2c),
      // Its butt on the ground, its head fore and aft, clear of the face.
      piece('SM_Prop_Rake_01', 'hand_r', [0, -0.57, 0.05], {
        rotate: [180, 90, 0],
        scale: 1.1,
      }),
    ],
  ),
  // Flat black cap and an open survey record.
  worker(
    'scribe',
    'Scribe',
    CRADLE,
    {hem: 0.36, trousers: 0x68645e, sash: 0x3c3734},
    [
      hair('SM_Chr_Attach_Hair_09'),
      block(
        'box',
        'charred',
        'head',
        [0, 0.2, -0.01],
        [0.2, 0.075, 0.19],
        [-8, 0, 0],
      ),
      piece('SM_Prop_Scroll_02', 'hand_r', [0, 0.04, 0.12], {
        rotate: [30, 0, 0],
        scale: 0.58,
      }),
    ],
    BEARING,
  ),
  // Shaved head, prayer beads, ringed staff and begging bowl.
  worker(
    'monk',
    'Monk',
    UPRIGHT_BOTH,
    {
      hem: 0.36,
      trousers: 0x87683e,
      sash: 0xbe8437,
      collar: 0xb5762a,
      shirt: 0xd9a24a,
      // Shaved.
      hair: 0xa9744f,
    },
    [
      ...MONK_STAFF,
      ...BEADS,
      piece('SM_Prop_Bowl_01', 'hand_l', [-0.02, -0.04, 0.08], {scale: 0.65}),
    ],
    {hand_l: 'under'},
  ),
  // Short black cap, hammer and a new blade held edge down.
  worker(
    'swordsmith',
    'Swordsmith',
    BOTH,
    {hem: 0.5, trousers: 0xdcd4c1, sash: 0xddd5c1, collar: 0xe6dcc4},
    [
      ...eboshi(0.1),
      SMITHS_HAMMER,
      piece('SM_Wep_Sword_02', 'hand_l', [-0.08, -0.02, 0.09], {
        rotate: [84, -11, 60],
      }),
    ],
    {hand_l: 'bar'},
  ),
  // Head and mouth wrapped against the powder; a two-headed pestle and a
  // sieve.
  worker(
    'miller',
    'Powder miller',
    UPRIGHT_LEFT,
    {hem: 0.7, trousers: 0x8a8780, sash: 0x646159, mask: 0xb9b2a2},
    [kerchief(0x77736a), ...PESTLE, SIEVE],
    {hand_r: 'bar'},
  ),
  // Flat black lacquered hat, the signal flag that boats are waved in with,
  // the tally board, and a chart at the belt.
  worker(
    'harbourMaster',
    'Harbour master',
    UPRIGHT_BOTH,
    {hem: 0.46, trousers: 0x5c6266, sash: 0x9b3c2d, beard: 'full'},
    [
      hat('SM_Prop_Hat_03', 0.176, 1, 'charred'),
      ...SIGNAL_FLAG,
      ...TALLY_BOARD,
      piece('SM_Prop_Scroll_01', 'pelvis', [0.19, 0.08, 0.1], {
        rotate: [0, 0, 60],
        scale: 0.7,
      }),
    ],
    {hand_l: 'under'},
  ),
  // White head cloth, a basket of leaves on the back, both hands free to
  // pick, and the sickle through the sash behind.
  worker(
    'teaFarmer',
    'Tea farmer',
    STAND,
    {hem: 0.7, trousers: 0x888d66, sash: 0xbcab6b},
    [
      kerchief(WHITE),
      piece('SM_Prop_Tool_Sickle_01', 'pelvis', [-0.01, 0.22, -0.16], {
        rotate: [90, -30, 0],
        scale: 0.8,
      }),
      piece('SM_Prop_Basket_01', 'spine_03', [0, -0.34, -0.33], {
        scale: 0.75,
      }),
      piece('SM_Gen_Env_Fern_01', 'spine_03', [0, 0.09, -0.33], {
        scale: 0.36,
      }),
      ...straps('wood'),
    ],
  ),
  // The tea master's soft black cap, a grey moustache and a tea tray.
  worker(
    'teaMaster',
    'Tea master',
    CRADLE,
    {hem: 0.3, trousers: 0x685e55, sash: 0x694b37},
    [
      block(
        'drum',
        'charred',
        'head',
        [0, 0.145, 0.006],
        [0.24, 0.085, 0.265],
        [-8, 0, 0],
      ),
      block(
        'box',
        'charred',
        'head',
        [0, 0.215, -0.03],
        [0.2, 0.065, 0.22],
        [-18, 0, 0],
      ),
      piece('SM_Chr_Attach_Facial_Hair_02', 'head', [0, 0.05, 0.01], {
        surface: 'stone',
      }),
      piece('SM_Prop_Tea_Set_01', 'hand_r', [0.16, -0.05, 0.1], {
        rotate: [0, 90, 0],
        scale: 0.48,
      }),
    ],
    BEARING,
  ),
];

export default WORKERS;
