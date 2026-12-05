/**
 * A seat's mark wherever a player is named: its family crest, as its
 * banners fly it, on a disc of its colour. The crests come with the art
 * (uiArt.ts); before then, and without it, the disc alone says whose.
 * Styled in theme.css.
 */
import type {JSX} from 'solid-js';
import {SEAT_COLOURS} from '../shared/seatColours';

/** A seat's colour as CSS writes it. Seats past the last colour go round. */
export function seatCss(seat: number): string {
  const colour = SEAT_COLOURS[seat % SEAT_COLOURS.length] ?? 0;
  return `#${colour.toString(16).padStart(6, '0')}`;
}

export function Crest(props: {seat: number}): JSX.Element {
  /** Where the seat's crest is in the sheet of four, 2 x 2. */
  const cell = (): number => props.seat % SEAT_COLOURS.length;
  return (
    <span
      class="crest"
      style={{
        '--seat': seatCss(props.seat),
        '--at': `${(cell() % 2) * 100}% ${(cell() >> 1) * 100}%`,
      }}
    />
  );
}
