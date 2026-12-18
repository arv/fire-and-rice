import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../../src/sim/commands.ts';
import * as CommandKind from '../../src/sim/ids/commandKindEnum.ts';
import {
  MAX_COMMANDS_PER_FRAME,
  ORDER_BURST,
  ORDER_RATE,
  RoomTable,
  TICK_MS,
  pumpRoom,
  queueCommands,
  type Room,
  type Seat,
} from './rooms.ts';

const table = new RoomTable();

function match(): Room {
  const room = table.createRoom('closed', {
    ai: 0,
    seed: 7,
    difficulty: 'normal',
  });
  for (let i = 0; i < 2; i++) table.addSeat(room, 'human', null);
  table.startMatch(room);
  return room;
}

/** The seat's own living units, by id. */
function unitsOf(room: Room, seat: Seat): number[] {
  return [...room.world!.units.values()]
    .filter(u => u.owner === seat.playerId)
    .map(u => u.id);
}

function move(unitIds: number[], i = 0): SimCommand {
  return {
    kind: CommandKind.moveUnits,
    unitIds,
    x: 10 + (i % 40),
    y: 10,
    queue: false,
  };
}

/** What the seat has waiting for the next tick, priced as the budget prices
 * it: one for the order, one for each unit it names. */
function queuedCost(room: Room, seat: Seat): number {
  return room.queued
    .filter(q => q.playerId === seat.playerId)
    .reduce(
      (sum, {cmd}) => sum + 1 + ('unitIds' in cmd ? cmd.unitIds.length : 0),
      0,
    );
}

function tick(room: Room): void {
  pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
}

let seq = 0;

/** A client in a loop: `frames` full frames of orders, each naming every
 * unit the seat has. */
function flood(room: Room, seat: Seat, frames: number): void {
  const units = unitsOf(room, seat);
  for (let f = 0; f < frames; f++) {
    queueCommands(
      room,
      seat,
      ++seq,
      Array.from({length: MAX_COMMANDS_PER_FRAME}, (_, i) => move(units, i)),
    );
  }
}

describe('the orders a seat may give', () => {
  it("are its own: one seat's flood never crowds out another's order", () => {
    const room = match();
    const [attacker, victim] = room.seats as [Seat, Seat];
    flood(room, attacker, 100);
    queueCommands(room, victim, ++seq, [move(unitsOf(room, victim))]);
    expect(
      room.queued.filter(q => q.playerId === victim.playerId),
    ).toHaveLength(1);
  });

  it(`cost at most ${ORDER_BURST} unit orders at once`, () => {
    const room = match();
    const seat = room.seats[0]!;
    flood(room, seat, 100);
    const cost = queuedCost(room, seat);
    expect(cost).toBeGreaterThan(ORDER_BURST - unitsOf(room, seat).length - 1);
    expect(cost).toBeLessThanOrEqual(ORDER_BURST);
  });

  it(`refill at ${ORDER_RATE} unit orders a second`, () => {
    const room = match();
    const seat = room.seats[0]!;
    flood(room, seat, 100);
    const left = seat.budget!;
    // One second of match time later, a second's worth fits again (with
    // what the first flood left), and no more.
    for (let i = 0; i < 1000 / TICK_MS; i++) tick(room);
    flood(room, seat, 100);
    const cost = queuedCost(room, seat);
    const units = unitsOf(room, seat).length;
    expect(cost).toBeGreaterThan(ORDER_RATE + left - units - 1);
    expect(cost).toBeLessThanOrEqual(ORDER_RATE + left);
  });

  it('let an honest order through whole: every unit the seat has', () => {
    const room = match();
    const seat = room.seats[0]!;
    const units = unitsOf(room, seat);
    queueCommands(room, seat, ++seq, [move(units)]);
    expect(room.queued.map(q => q.cmd)).toEqual([move(units)]);
  });

  it("name each of the seat's units once, and no one else's", () => {
    const room = match();
    const [seat, other] = room.seats as [Seat, Seat];
    const [a, b] = unitsOf(room, seat) as [number, number];
    const theirs = unitsOf(room, other)[0]!;
    queueCommands(room, seat, ++seq, [move([a, theirs, b, a, 9_999_999, b])]);
    expect(room.queued.map(q => q.cmd)).toEqual([move([a, b])]);
    // And so the replay keeps what was applied, nothing more.
    tick(room);
    expect(room.replay!.commands.at(-1)!.commands).toContainEqual({
      playerId: seat.playerId,
      cmd: move([a, b]),
    });
  });
});
