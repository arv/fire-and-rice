/**
 * The audition page: `pnpm dev`, then /src/audio/dev/sounds.html. Every sound
 * in sounds.ts and each layer of the ambience, to be listened to one by one.
 * Not part of the game's build.
 */
import {Ambience, SILENCE, type AmbienceMix} from '../ambience.ts';
import {audioEngine} from '../engine.ts';
import {audioSettings, changeAudioSettings} from '../settings.ts';
import {SOUNDS, type SoundDef, type SoundId} from '../sounds.ts';

const engine = audioEngine();

const GROUPS: readonly [SoundDef['group'], string][] = [
  ['work', 'Work near the camera'],
  ['notice', 'Buildings, alerts and news'],
  ['combat', 'Combat and falling buildings'],
  ['nature', 'Creatures'],
];

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function button(text: string, press: () => void): HTMLButtonElement {
  const element = make('button', text);
  element.type = 'button';
  element.addEventListener('click', press);
  return element;
}

/** Past the limiter, which would refuse the same sound twice in a row. */
function play(id: SoundId, pan = 0): void {
  engine.reset();
  engine.play(id, {pan});
}

const controls = document.getElementById('controls')!;
const volume = make('input');
volume.type = 'range';
volume.max = '100';
volume.value = String(audioSettings().volume * 100);
volume.addEventListener('input', () =>
  changeAudioSettings({volume: volume.valueAsNumber / 100, muted: false}),
);
const volumeLabel = make('label', 'Volume ');
volumeLabel.append(volume);
controls.append(volumeLabel);

let bed: Ambience | null = null;
engine.whenReady((ctx, out) => {
  bed = new Ambience(ctx, out);
});
const mix: AmbienceMix = {...SILENCE};
const LAYERS: readonly [keyof AmbienceMix, string][] = [
  ['wind', 'Wind'],
  ['water', 'Water in view'],
  ['rain', 'Rain'],
];
for (const [key, name] of LAYERS) {
  const toggle = button(name, () => {
    mix[key] = mix[key] > 0 ? 0 : 1;
    toggle.setAttribute('aria-pressed', String(mix[key] > 0));
    changeAudioSettings({ambience: true});
    bed?.set(mix);
  });
  toggle.setAttribute('aria-pressed', 'false');
  controls.append(toggle);
}

const list = document.getElementById('list')!;
for (const [group, title] of GROUPS) {
  list.append(make('h2', title));
  for (const sound of SOUNDS) {
    if (sound.group !== group) continue;
    const id: SoundId = sound.id;
    const row = make('div');
    row.className = 'row';
    row.append(
      button('Play', () => play(id)),
      button('×6', () => {
        for (let n = 0; n < 6; n++) {
          const wait = n * Math.max(450, sound.seconds * 500);
          setTimeout(() => play(id, Math.random() - 0.5), wait);
        }
      }),
      make('strong', sound.name),
      make('span', `${sound.when} (${id})`),
    );
    list.append(row);
  }
}
