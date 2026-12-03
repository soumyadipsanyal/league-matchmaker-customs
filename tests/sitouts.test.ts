import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createMatchmaker } from '../src/engine/matchmaker.ts';
import { makeRng } from '../src/engine/rng.ts';
import { drawSitOrder, scheduleFromOrder, sitOrderFromGames } from '../src/engine/rotation.ts';
import { addGame, emptyRecords, pastSitOuts, validateSitOutHistory, type RecordGame, type SitOutHistory } from '../src/lib/records.ts';
import { ROLES } from '../src/lib/roles.ts';
import type { LockedRosterFile } from '../src/lib/roster.ts';
import { syntheticRoster, toMatch } from './helpers.ts';

// Made-up players and nights throughout.
const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];

describe('drawing who sits out', () => {
  it('puts whoever has sat out least first', () => {
    const order = drawSitOrder(names, { A: 2, B: 1, C: 1 }, makeRng(3));
    expect(order.slice(-3).sort()).toEqual(['A', 'B', 'C']);
    expect(order.at(-1)).toBe('A');
    expect(new Set(order).size).toBe(names.length);
  });

  it('gives everyone level an equal chance', () => {
    // 12 players, 3 games: 6 sit out once. Over many draws each should be near 50%.
    const sat = new Map(names.map((n) => [n, 0]));
    const rng = makeRng(11);
    const draws = 6000;
    for (let i = 0; i < draws; i++) for (const n of drawSitOrder(names, {}, rng).slice(0, 6)) sat.set(n, sat.get(n)! + 1);
    for (const c of sat.values()) expect(Math.abs(c / draws - 0.5)).toBeLessThan(0.03);
  });

  it('rebuilds the same sit-outs from a set of games', () => {
    const order = drawSitOrder(names, {}, makeRng(5));
    const schedule = scheduleFromOrder(order.map((n) => names.indexOf(n)), 3).map((s) => s.map((i) => names[i]));
    const again = sitOrderFromGames(names, schedule);
    expect(scheduleFromOrder(again.map((n) => names.indexOf(n)), 3).map((s) => s.map((i) => names[i]))).toEqual(schedule);
  });
});

describe('teams made around drawn sit-outs', () => {
  const roster = toMatch(syntheticRoster(12, 9));
  const ids = roster.map((p) => p.name);

  it('sits out exactly who was drawn, game by game, and still balances each ten', () => {
    const order = [...ids].reverse();
    const res = createMatchmaker()({ players: roster, games: 3, mode: 'make', sitOrder: order });
    expect(res.games.map((g) => [...g.out].sort())).toEqual([order.slice(0, 2).sort(), order.slice(2, 4).sort(), order.slice(4, 6).sort()]);
    for (const g of res.games) expect(g.score).toBeCloseTo(g.best, 9);
  });

  it('keeps the same sit-outs on Shuffle', () => {
    const order = [...ids];
    const run = createMatchmaker();
    const made = run({ players: roster, games: 3, mode: 'make', sitOrder: order });
    const shuffled = run({ players: roster, games: 3, mode: 'shuffle', seed: 42, sitOrder: order, avoid: made.games.map((g) => g.out.join()) });
    expect(shuffled.games.map((g) => g.out)).toEqual(made.games.map((g) => g.out));
  });

  it("still lets last game's sit-outs play first, carrying on from today's record", () => {
    const order = [...ids];
    const res = createMatchmaker()({
      players: roster,
      games: 1,
      mode: 'make',
      sitOrder: order,
      history: { satOut: { [ids[0]]: 1, [ids[1]]: 1 }, lastOut: [ids[0], ids[1]] },
    });
    expect(res.games[0].out).not.toContain(ids[0]);
    expect(res.games[0].out).not.toContain(ids[1]);
  });
});

describe('past sit-outs', () => {
  // Different teams each game, so each counts as its own game.
  const g = (out: string[]): RecordGame => ({
    blue: ROLES.map((role, k) => ({ name: `b${k}-${out.join('')}`, role })),
    red: ROLES.map((role, k) => ({ name: `r${k}-${out.join('')}`, role })),
    out,
  });

  it('counts saved nights and hand-typed nights, but not tonight or a night twice', () => {
    let file = addGame(emptyRecords(), '2026-12-03', g(['A', 'B'])).file;
    file = addGame(file, '2026-12-03', g(['C', 'D'])).file;
    file = addGame(file, '2026-12-10', g(['A', 'E'])).file; // tonight
    const typed: SitOutHistory = {
      nights: [
        { date: '2026-11-26', satOut: { A: 1, F: 1 } },
        { date: '2026-12-03', satOut: { Z: 5 } }, // saved as well: not counted again
      ],
    };
    expect(pastSitOuts(file, typed, '2026-12-10')).toEqual({ A: 2, B: 1, C: 1, D: 1, F: 1 });
  });

  it('has a well-formed sit-out history for the real roster', () => {
    const history = JSON.parse(fs.readFileSync(new URL('../src/data/sitout-history.json', import.meta.url), 'utf8')) as unknown;
    const locked = JSON.parse(fs.readFileSync(new URL('../src/data/roster.locked.json', import.meta.url), 'utf8')) as LockedRosterFile;
    expect(validateSitOutHistory(history, new Set(locked.players.map((p) => p.name)))).toEqual([]);
    expect(validateSitOutHistory({ nights: [{ date: '2026-11-26', satOut: { Nobody: 0 } }] }, new Set(['A']))).toHaveLength(2);
  });
});
