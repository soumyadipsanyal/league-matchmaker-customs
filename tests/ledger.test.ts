import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createMatchmaker } from '../src/engine/matchmaker.ts';
import { makeRng, randInt, shuffleInPlace } from '../src/engine/rng.ts';
import { drawSitOrder, freshStart, scheduleFromOrder } from '../src/engine/rotation.ts';
import { attendance, ledger, sitOutOutlook } from '../src/lib/ledger.ts';
import { knownGames, pastSitOuts, playerHistory, RECENT_NIGHTS, type RecordGame, type RecordsFile, type SitOutHistory } from '../src/lib/records.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import type { LockedRosterFile, PublicPlayer } from '../src/lib/roster.ts';
import type { StatLine, StatsFile } from '../src/lib/stats.ts';
import { syntheticRoster, toMatch } from './helpers.ts';

// Made-up players and nights throughout.
const pub = (name: string, mains: Role[], secondary?: Role[]): PublicPlayer => ({ name, roles: [...mains, ...(secondary ?? [])], mains, ...(secondary ? { secondary } : {}), ot: [] });

const roster: PublicPlayer[] = [
  pub('M', ['mid']), // never been
  pub('L', ['top']),
  pub('K', ['top']),
  pub('A', ['top']),
  pub('B', ['mid'], ['jg']), // plays jungle: secondary
  pub('C', ['top', 'sp']), // plays mid: off-role
  pub('D', ['adc']),
  pub('E', ['sp']),
  pub('F', ['top']),
  pub('G', []), // no roles set
  pub('H', ['mid']),
  pub('I', ['adc']),
  pub('J', ['sp']),
];

/** Each side is five names in role order. */
const game = (blue: string, red: string, out: string[]): RecordGame => ({
  blue: blue.split(' ').map((name, k) => ({ name, role: ROLES[k] })),
  red: red.split(' ').map((name, k) => ({ name, role: ROLES[k] })),
  out,
});
const lines = (side: string): StatLine[] => side.split(' ').map((player, k) => ({ player, champ: 'Annie', role: ROLES[k], k: 1, d: 1, a: 1, cs: 100, gold: 9000 }));

const records: RecordsFile = {
  nights: [
    { date: '2026-12-03', games: [game('A B C D E', 'F G H I J', ['K', 'L']), game('K B C D E', 'L G H I J', ['A', 'F'])] },
    { date: '2026-12-10', games: [game('K B C Zed E', 'L G H I J', ['D', 'F'])] }, // A missed it; Zed is a guest
    { date: '2026-12-17', games: [] }, // opened, nothing saved
  ],
};
const stats: StatsFile = {
  nights: [
    { date: '2026-11-26', games: [{ game: 1, duration: '30:00', winner: 'blue', blue: lines('A B C D E'), red: lines('F G H I J') }] },
    // Saved as well: the saved games count, not these.
    { date: '2026-12-10', games: [{ game: 1, duration: '30:00', winner: 'red', blue: lines('A B C D E'), red: lines('F G H I J') }] },
  ],
};
const typed: SitOutHistory = {
  nights: [
    { date: '2026-11-19', satOut: { K: 1 } }, // nothing else known about this night
    { date: '2026-11-26', satOut: { K: 1, L: 2 } },
    { date: '2026-12-03', satOut: { E: 5 } }, // saved as well: not counted
  ],
};

const mainsOf = (players: readonly PublicPlayer[]) => new Map(players.map((p) => [p.name, p.mains]));

/** The rows must say what the app's own bookkeeping says. */
function expectAgreement(r: RecordsFile, s: StatsFile, h: SitOutHistory, players: readonly PublicPlayer[]) {
  const rows = ledger(r, s, h, players);
  const history = playerHistory(knownGames(r, s), mainsOf(players));
  const past = pastSitOuts(r, h, '');
  expect(rows.map((x) => x.name)).toEqual(players.map((p) => p.name));
  for (const row of rows) {
    expect(row.satOut).toBe(past[row.name] ?? 0);
    expect(row.owed).toBe(history.owed.includes(row.name));
    expect(row.playsNext).toBe(history.lastOut.includes(row.name));
    expect(row.playsNext).toBe(row.last?.role === 'out');
    expect(row.recentOffMain).toEqual(history.offRoles[row.name] ?? {});
    expect(row.main + row.secondary + row.offRole).toBe(row.games);
    const offMain = Object.values(row.offMainRoles).reduce((a, b) => a + b, 0);
    expect(offMain).toBe(row.secondary + row.offRole);
  }
  return rows;
}

describe('the fairness ledger', () => {
  const row = (name: string) => ledger(records, stats, typed, roster).find((r) => r.name === name)!;

  it('agrees with the bookkeeping the team maker uses, roster players only', () => {
    expectAgreement(records, stats, typed, roster);
  });

  it('counts main, secondary and off-role games', () => {
    expect(row('B')).toEqual({
      name: 'B',
      nights: 3,
      games: 4,
      satOut: 0,
      main: 0,
      secondary: 4,
      offRole: 0,
      offMainRoles: { jg: 4 },
      recentOffMain: { jg: 4 },
      lastNight: '2026-12-10',
      last: { date: '2026-12-10', role: 'jg' },
      owed: true,
      playsNext: false,
    });
    expect(row('C')).toMatchObject({ main: 0, secondary: 0, offRole: 4, offMainRoles: { mid: 4 }, owed: true });
    expect(row('E')).toMatchObject({ games: 4, satOut: 0, main: 4, offMainRoles: {}, owed: false });
  });

  it('counts every game as main for a player with no roles set', () => {
    expect(row('G')).toMatchObject({ games: 4, main: 4, secondary: 0, offRole: 0, offMainRoles: {}, owed: false });
  });

  it('keeps the last game of someone who sat out and then missed a night', () => {
    expect(row('A')).toMatchObject({ nights: 2, games: 2, satOut: 1, lastNight: '2026-12-03', last: { date: '2026-12-03', role: 'out' }, playsNext: true });
    expect(row('D')).toMatchObject({ nights: 3, games: 3, satOut: 1, last: { date: '2026-12-10', role: 'out' }, playsNext: true });
  });

  it('counts typed-in sit-outs, which have no games to be their last', () => {
    expect(row('K')).toMatchObject({ nights: 4, games: 2, satOut: 3, last: { date: '2026-12-10', role: 'top' }, playsNext: false });
    expect(row('L')).toMatchObject({ nights: 3, games: 2, satOut: 3 });
    const onlyTyped = ledger({ nights: [] }, { nights: [] }, typed, roster).find((r) => r.name === 'K')!;
    expect(onlyTyped).toMatchObject({ nights: 2, games: 0, satOut: 2, lastNight: '2026-11-26', last: null, playsNext: false });
  });

  it('has an empty row for someone who has never been', () => {
    expect(row('M')).toMatchObject({ nights: 0, games: 0, satOut: 0, offMainRoles: {}, recentOffMain: {}, lastNight: null, last: null, owed: false, playsNext: false });
  });

  it('counts off-main roles over every night, and the recent ones separately', () => {
    const nights = Array.from({ length: RECENT_NIGHTS + 2 }, (_, i) => ({ date: `2026-10-0${i + 1}`, games: [game('A B C D E', 'F G H I J', [])] }));
    const c = expectAgreement({ nights }, { nights: [] }, { nights: [] }, roster).find((r) => r.name === 'C')!;
    expect(c.offMainRoles).toEqual({ mid: RECENT_NIGHTS + 2 });
    expect(c.recentOffMain).toEqual({ mid: RECENT_NIGHTS });
  });

  it('lists who was at each night, newest first, guests last', () => {
    expect(attendance(records, stats, typed, roster)).toEqual([
      { date: '2026-12-10', names: ['L', 'K', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'Zed'] },
      { date: '2026-12-03', names: ['L', 'K', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] },
      { date: '2026-11-26', names: ['L', 'K', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] },
      { date: '2026-11-19', names: ['K'] },
    ]);
    // Nobody on the roster: A to Z.
    expect(attendance(records, stats, typed, [])[0].names).toEqual(['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'Zed']);
  });

  it('runs on the shipped files', () => {
    const read = (file: string) => JSON.parse(fs.readFileSync(new URL(`../src/data/${file}`, import.meta.url), 'utf8')) as unknown;
    const r = read('match-records.json') as RecordsFile;
    const s = read('match-stats.json') as StatsFile;
    const h = read('sitout-history.json') as SitOutHistory;
    const { players } = read('roster.locked.json') as LockedRosterFile;
    const rows = expectAgreement(r, s, h, players);
    const nights = attendance(r, s, h, players);
    for (const x of rows) expect(x.nights).toBe(nights.filter((n) => n.names.includes(x.name)).length);
  });
});

describe('the sit-out outlook', () => {
  const pool = (n: number) => Array.from({ length: n }, (_, i) => `P${String(i + 1).padStart(2, '0')}`);

  it('has nobody sitting out with ten or fewer', () => {
    const o = sitOutOutlook(pool(10), { P01: 2 }, { satOut: {}, lastOut: ['P03'] });
    expect(o).toMatchObject({ perGame: 0, certain: [], drawnFrom: [], draw: 0, safe: [] });
    expect(o.order).toHaveLength(10);
    expect(o.order.at(-1)).toEqual({ name: 'P01', past: 2, tonight: 0, safe: false });
    expect(sitOutOutlook([], {})).toEqual({ perGame: 0, certain: [], drawnFrom: [], draw: 0, safe: [], order: [] });
  });

  it('draws from everyone level when nobody is behind', () => {
    expect(sitOutOutlook(pool(12), {})).toMatchObject({ perGame: 2, certain: [], drawnFrom: pool(12), draw: 2, safe: [] });
  });

  it('takes whole groups while they fit, then draws from the next', () => {
    const past = Object.fromEntries(pool(13).map((n) => [n, 2]));
    // One has never sat out, four have once: one certain, two of the four drawn. Lists keep the pool's order.
    const o = sitOutOutlook(pool(13), { ...past, P09: 0, P11: 1, P02: 1, P05: 1, P07: 1 });
    expect(o).toMatchObject({ perGame: 3, certain: ['P09'], drawnFrom: ['P02', 'P05', 'P07', 'P11'], draw: 2 });
    expect(o.order.slice(0, 5).map((e) => e.name)).toEqual(['P09', 'P02', 'P05', 'P07', 'P11']);
  });

  it('has no draw when a group ends exactly at the cut', () => {
    const past = Object.fromEntries(pool(12).map((n) => [n, 1]));
    expect(sitOutOutlook(pool(12), { ...past, P08: 0, P03: 0 })).toMatchObject({ certain: ['P03', 'P08'], drawnFrom: [], draw: 0 });
  });

  it("puts tonight's sit-outs before earlier nights, and keeps last game's sit-outs safe", () => {
    const past = { ...Object.fromEntries(pool(12).map((n) => [n, 3])), P01: 0, P02: 0, P03: 0 };
    const satOut = { P01: 1, P02: 1, P03: 1, P04: 1 };
    const o = sitOutOutlook(pool(12), past, { satOut, lastOut: ['P03', 'P04', 'Someone else'] });
    expect(o).toMatchObject({ certain: [], drawnFrom: pool(12).slice(4), draw: 2, safe: ['P03', 'P04'] });
    // Sat out their own last game on an earlier night: safe, even with the fewest sit-outs.
    expect(sitOutOutlook(pool(12), past, { satOut: {}, lastOut: ['P02'] })).toMatchObject({ certain: ['P01', 'P03'], safe: ['P02'] });
  });

  it("drops the safe rule when it can't be kept", () => {
    // 18 in, 8 sit out: with 11 safe only 7 would be left to choose from.
    const lastOut = pool(18).slice(0, 11);
    const o = sitOutOutlook(pool(18), {}, { satOut: {}, lastOut });
    expect(o).toMatchObject({ perGame: 8, safe: [], drawnFrom: pool(18), draw: 8 });
    expect(o.order.some((e) => e.safe)).toBe(false);
    expect(sitOutOutlook(pool(18), {}, { satOut: {}, lastOut: lastOut.slice(0, 10) }).certain).toEqual(pool(18).slice(10));
  });

  it('matches the real draw, over many made-up nights', { timeout: 60_000 }, () => {
    const rng = makeRng(2026);
    const seen = { certain: 0, draw: 0, noDraw: 0, safe: 0, dropped: 0 };
    for (let c = 0; c < 300; c++) {
      const names = shuffleInPlace(rng, pool(11 + (c % 10)));
      const counts = (max: number) => Object.fromEntries(names.map((n) => [n, randInt(rng, max + 1)]));
      const past = counts(randInt(rng, 5));
      // A third with nothing from tonight, and sometimes far more safe than the rule can take.
      const lastOut = [...shuffleInPlace(rng, [...names]).slice(0, randInt(rng, rng() < 0.3 ? names.length + 1 : names.length - 9)), 'Someone else'];
      const tonight = c % 3 === 0 ? undefined : { satOut: counts(randInt(rng, 3)), lastOut };
      const o = sitOutOutlook(names, past, tonight);

      // As createMatchmaker() builds it from `history`.
      const index = new Map(names.map((n, i) => [n, i]));
      const start = freshStart(names.length);
      for (const [n, k] of Object.entries(tonight?.satOut ?? {})) start.count[index.get(n)!] = k;
      start.prev = (tonight?.lastOut ?? []).map((n) => index.get(n)).filter((i): i is number => i !== undefined);

      const could = new Set([...o.certain, ...o.drawnFrom]);
      const turnedUp = new Set<string>();
      for (let d = 0; d < 400; d++) {
        const order = drawSitOrder(names, past, rng).map((n) => index.get(n)!);
        const out = scheduleFromOrder(order, 1, start)[0].map((i) => names[i]);
        const sat = new Set(out);
        const ok = out.length === o.perGame && o.certain.every((n) => sat.has(n)) && out.every((n) => could.has(n)) && !o.safe.some((n) => sat.has(n));
        if (!ok) expect.fail(`case ${c}: drew ${out.join(' ')} but the outlook said ${JSON.stringify(o)}`);
        for (const n of out) turnedUp.add(n);
      }
      expect([...could].filter((n) => !turnedUp.has(n))).toEqual([]);
      expect(o.certain.length + o.draw).toBe(o.perGame);
      // A real draw always leaves somebody out of it.
      if (o.draw > 0) expect(o.drawnFrom.length).toBeGreaterThan(o.draw);
      else expect(o.drawnFrom).toEqual([]);

      if (o.certain.length) seen.certain++;
      if (o.draw) seen.draw++;
      else seen.noDraw++;
      if (o.safe.length) seen.safe++;
      if (start.prev.length && !o.safe.length) seen.dropped++;
    }
    // The cases covered every branch.
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
  });

  it('matches the teams actually made', { timeout: 60_000 }, () => {
    const rng = makeRng(77);
    for (const n of [11, 12, 14]) {
      const players = toMatch(syntheticRoster(n, 9));
      const names = players.map((p) => p.name);
      for (let c = 0; c < 5; c++) {
        const past = Object.fromEntries(names.map((x) => [x, randInt(rng, 3)]));
        const history = { satOut: Object.fromEntries(names.map((x) => [x, randInt(rng, 2)])), lastOut: names.filter(() => rng() < 0.2) };
        const o = sitOutOutlook(names, past, history);
        const { out } = createMatchmaker()({ players, games: 1, mode: 'make', sitOrder: drawSitOrder(names, past, rng), history }).games[0];
        expect(out).toHaveLength(o.perGame);
        expect(out).toEqual(expect.arrayContaining(o.certain));
        expect([...o.certain, ...o.drawnFrom]).toEqual(expect.arrayContaining(out));
        for (const x of o.safe) expect(out).not.toContain(x);
      }
    }
  });
});
