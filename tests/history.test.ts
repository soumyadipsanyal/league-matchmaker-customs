import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createMatchmaker } from '../src/engine/matchmaker.ts';
import { addGame, emptyRecords, knownGames, playerHistory, type KnownGame, type RecordGame } from '../src/lib/records.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import type { LockedRosterFile } from '../src/lib/roster.ts';
import type { StatsFile } from '../src/lib/stats.ts';
import { player, toMatch } from './helpers.ts';

// Made-up players and games, except where it says "real data".
const mains = new Map<string, Role[]>([
  ['Me', ['jg']],
  ['B', ['top']],
  ['C', ['mid']],
]);
const game = (date: string, placements: [string, Role][], out: string[] | null): KnownGame => ({
  date,
  placements: placements.map(([name, role]) => ({ name, role })),
  out,
});

describe("each player's own last game", () => {
  it('sat out game X, missed X+1, back for X+2: still counts as having sat out their last game', () => {
    const games = [
      game('2026-12-03', [['B', 'top']], ['Me']), // game X: I sit out
      game('2026-12-03', [['B', 'top']], ['C']), // game X+1: I'm not there
    ];
    expect(playerHistory(games, mains).lastOut).toEqual(['C', 'Me']);
  });

  it('off-role in game X, missed X+1, back for X+2: still owed their main role', () => {
    const games = [game('2026-12-03', [['Me', 'top']], []), game('2026-12-03', [['B', 'top']], [])];
    expect(playerHistory(games, mains).owed).toEqual(['Me']);
  });

  it('sitting out in between leaves them owed; playing on main squares it', () => {
    expect(playerHistory([game('2026-12-03', [['Me', 'adc']], []), game('2026-12-03', [], ['Me'])], mains).owed).toEqual(['Me']);
    expect(playerHistory([game('2026-12-03', [['Me', 'adc']], []), game('2026-12-03', [['Me', 'jg']], [])], mains).owed).toEqual([]);
  });

  it('carries over from earlier nights', () => {
    const games = [game('2026-11-26', [['Me', 'adc']], ['C'])];
    expect(playerHistory(games, mains)).toMatchObject({ owed: ['Me'], lastOut: ['C'] });
  });
});

describe('off-roles over recent nights', () => {
  it('counts each off-role over the last four nights only', () => {
    const dates = ['2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03'];
    const games = dates.map((d) => game(d, [['Me', 'adc'], ['B', 'top']], []));
    expect(playerHistory(games, mains).offRoles).toEqual({ Me: { adc: 4 } });
  });

  it('takes saved games, plus scoreboard-only nights that were never saved', () => {
    const g: RecordGame = { blue: ROLES.map((role, k) => ({ name: `b${k}`, role })), red: ROLES.map((role, k) => ({ name: `r${k}`, role })), out: ['Me'] };
    const records = addGame(emptyRecords(), '2026-12-03', g).file;
    const line = (p: string, role: Role) => ({ player: p, champ: 'Ahri', role, k: 0, d: 0, a: 0, cs: 0, gold: 0 });
    const stats: StatsFile = {
      nights: [
        { date: '2026-11-26', games: [{ game: 1, duration: '30:00', winner: 'blue', blue: [line('Me', 'adc')], red: [] }] },
        { date: '2026-12-03', games: [{ game: 1, duration: '30:00', winner: 'blue', blue: [line('Me', 'mid')], red: [] }] }, // saved: not counted twice
      ],
    };
    const known = knownGames(records, stats);
    expect(known.map((k) => [k.date, k.out])).toEqual([
      ['2026-11-26', null],
      ['2026-12-03', ['Me']],
    ]);
    expect(playerHistory(known, mains)).toMatchObject({ offRoles: { Me: { adc: 1 } }, lastOut: ['Me'] });
  });

  it('real data: Shafkat (main jungle) played ADC in all three games on 26 November', () => {
    const stats = JSON.parse(fs.readFileSync(new URL('../src/data/match-stats.json', import.meta.url), 'utf8')) as StatsFile;
    const locked = JSON.parse(fs.readFileSync(new URL('../src/data/roster.locked.json', import.meta.url), 'utf8')) as LockedRosterFile;
    const realMains = new Map(locked.players.map((p) => [p.name, p.mains]));
    const h = playerHistory(knownGames(emptyRecords(), stats), realMains);
    expect(h.offRoles.Shafkat).toEqual({ adc: 3 });
  });
});

describe('the engine and repeated off-roles', () => {
  // Ten made-up players, three of them junglers, so someone has to go off-role.
  // Fairest with no history: Flex (jungle; top and mid one step down) plays top, on the other team from Other (top; mid) at mid.
  const ten = [
    player('J1', 6, { jg: 0 }),
    player('J2', 6, { jg: 0 }),
    player('Flex', 6, { jg: 0, top: 1, mid: 1 }),
    player('Top', 6, { top: 0 }),
    player('Mid', 6, { mid: 0 }),
    player('Other', 6, { top: 0, mid: 1 }),
    player('Adc1', 6, { adc: 0 }),
    player('Adc2', 6, { adc: 0 }),
    player('Sup1', 6, { sp: 0 }),
    player('Sup2', 6, { sp: 0 }),
  ];
  const flexRole = (roleCounts?: Record<string, Partial<Record<Role, number>>>) => {
    const g = createMatchmaker()({ players: toMatch(ten), games: 1, mode: 'make', roleCounts }).games[0];
    return [...g.blue, ...g.red].find((p) => p.name === 'Flex')!.role;
  };

  it('moves someone to a different role when they keep getting the same off-role', () => {
    expect(flexRole()).toBe('top');
    expect(flexRole({ Flex: { top: 3 } })).not.toBe('top');
    // Earlier times in a different off-role don't push them out of this one.
    expect(flexRole({ Flex: { mid: 3 } })).toBe('top');
  });

  it('lets a secondary role repeat', () => {
    const withSecondary = ten.map((p) => (p.name === 'Flex' ? { ...p, secondary: ['top' as Role] } : p));
    const g = createMatchmaker()({ players: toMatch(withSecondary), games: 1, mode: 'make', roleCounts: { Flex: { top: 3 } } }).games[0];
    expect([...g.blue, ...g.red].find((p) => p.name === 'Flex')!.role).toBe('top');
  });
});
