/**
 * Which Fire and Rice a build is. Two deploys run side by side — the stable
 * one built from the `stable` branch and the staging one built from
 * `main` — and installed to a phone they are indistinguishable unless the
 * build says which it is: the same name, the same icon, the same title.
 * The channel is decided once, at build time, from the branch being built
 * (see vite.config.ts), and everything that names the app reads it from
 * here: the document title, the web app manifest and the icons it points
 * at (appIdentityPlugin.ts), and the tag the start menu wears.
 *
 * Only a build of `stable` is stable. main is staging, and so is every
 * feature branch and every checkout with no branch to name — a build that
 * cannot prove it is the stable one is not allowed to look like it.
 */

export type Channel = 'stable' | 'staging';

/** The branch the stable deploy is built from. */
export const STABLE_BRANCH = 'stable';

export function channelFor(branch: string): Channel {
  return branch === STABLE_BRANCH ? 'stable' : 'staging';
}

/** The icon files each channel ships, by the URL the document and the
 * manifest name them under. Every channel has all three. */
export const ICON_FILES = [
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
] as const;

/** What each of them is the size of — the one place that says so. The
 * manifest's `sizes` strings are built from this below and the renderer
 * bakes to it (identity/render.ts), so the number a file is declared to be
 * and the number it is rendered at cannot drift apart. Typed against
 * ICON_FILES, so adding a file there without a size here does not
 * compile. */
export const ICON_SIZES: Record<(typeof ICON_FILES)[number], number> = {
  'icon-192.png': 192,
  'icon-512.png': 512,
  'apple-touch-icon.png': 180,
};

/** A manifest icon entry. Only the two the manifest names are built this
 * way; apple-touch-icon is a link tag in index.html, not a manifest icon. */
function manifestIcon(
  file: (typeof ICON_FILES)[number],
  purpose?: 'maskable',
): Record<string, string> {
  const edge = ICON_SIZES[file];
  return {
    src: `/${file}`,
    sizes: `${edge}x${edge}`,
    type: 'image/png',
    ...(purpose === undefined ? {} : {purpose}),
  };
}

export interface Identity {
  channel: Channel;
  /** The document's `<title>`: the tab, the installed window, and the
   * home-screen label on iOS, which reads no manifest name. */
  title: string;
  /** The web app manifest, served as /manifest.webmanifest. */
  manifest: Record<string, unknown>;
}

const NAMES: Record<Channel, {name: string; shortName: string}> = {
  stable: {name: 'Fire and Rice', shortName: 'Fire & Rice'},
  // short_name is what a home screen prints under the icon, and it
  // truncates past about twelve characters.
  staging: {name: 'Fire and Rice Staging', shortName: 'Fire Staging'},
};

export function identityFor(channel: Channel): Identity {
  const {name, shortName} = NAMES[channel];
  return {
    channel,
    title: name,
    manifest: {
      name,
      short_name: shortName,
      description:
        'A village strategy game in feudal Japan: watch your people carry every log and bowl of rice.',
      start_url: '/',
      scope: '/',
      display_override: ['fullscreen', 'standalone'],
      display: 'fullscreen',
      // Installed, it is held sideways, which the game is laid out for.
      // iOS reads no orientation from a manifest.
      orientation: 'landscape',
      // Both are the icon's own colours (identity/stable/icon.svg). The
      // splash an installed app opens on is the icon over
      // background_color, so that is the icon's field and the two meet
      // without an edge. theme_color tints the system bars over the running
      // game, which is dark, so it is the crow's ink and not the field;
      // index.html's theme-color meta says the same for a browser tab.
      background_color: '#efe3cc',
      theme_color: '#15110f',
      icons: [
        manifestIcon('icon-192.png'),
        manifestIcon('icon-512.png'),
        manifestIcon('icon-512.png', 'maskable'),
      ],
    },
  };
}
