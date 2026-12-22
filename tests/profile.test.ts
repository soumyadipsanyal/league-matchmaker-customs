import { describe, expect, it } from 'vitest';
import { rankPlayers, scoreLines } from '../src/lib/performance.ts';
import { ordinal, playerProfile, profileNames, signed, type ProfileSources } from '../src/lib/profile.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import type { PublicPlayer } from '../src/lib/roster.ts';
import { aggregate, type StatGame, type StatLine } from '../src/lib/stats.ts';

// Made-up players and games throughout.
const pub = (name: string, mains: Role[], secondary: Role[] = []): PublicPlayer => ({ name, roles: [...mains, ...secondary], mains, secondary, ot: [] });

/** Five "name:champion" in role order. Everyone gets a plain line unless `special` changes it. */
const team = (side: string, special: Record<string, Partial<StatLine>>): StatLine[] =>
  side.split(' ').map((s, i) => {
    const [player, champ = 'Annie'] = s.split(':');
    return { player, champ, role: ROLES[i], k: 2, d: 4, a: 5, cs: 150, gold: 10_000, dmg: 15_000, vision: 20, ...special[player] };
  });
const game = (n: number, winner: 'blue' | 'red', blue: string, red: string, special: Record<string, Partial<StatLine>> = {}): StatGame => ({
  game: n,
  duration: '30:00',
  winner,
  blue: team(blue, special),
  red: team(red, special),
});

const players = [pub('Ann', ['top'], ['jg']), pub('Bo', ['jg']), pub('Cy', ['mid']), pub('Di', ['adc']), pub('Ed', ['sp']), pub('New', ['mid']), pub('Benched', ['top'])];

const sources: ProfileSources = {
  stats: {
    // Newest night first, and games out of order, to check the page sorts for itself.
    nights: [
      {
        date: '2026-12-03',
        games: [
          game(2, 'red', 'Bo:Darius Ann:Vi Cy Di Ed', 'Fi Gu Hal Ivy Jo', { Ann: { k: 1, d: 6, a: 3 } }),
          game(1, 'blue', 'Ann:Garen Gu Cy Di Ed', 'Fi Bo Hal Ivy Jo', { Ann: { k: 10, d: 0, a: 4, gold: 12_680 }, Fi: { d: 9 } }),
        ],
      },
      {
        date: '2026-11-26',
        games: [
          game(1, 'red', 'Fi Bo Cy Di Ed', 'Ann:Zac Gu Hal Ivy Jo', { Ann: { k: 3, d: 2, a: 5, gold: 8_924 } }),
          game(2, 'blue', 'Bo:Darius Gu Cy Di Ann:Zac', 'Fi Ed Hal Ivy Jo', { Ann: { k: 0, d: 3, a: 14, vision: 90 }, Cy: { k: 10 } }),
        ],
      },
    ],
  },
  records: { nights: [] },
  sitOuts: { nights: [{ date: '2026-11-26', satOut: { Ann: 1, Benched: 2 } }] },
  players,
};
const ann = playerProfile('Ann', sources);

describe('playerProfile', () => {
  it('lists every game newest first, with the lane opponent', () => {
    expect(ann.lines.map((l) => [l.date, l.game, l.won, l.line.champ])).toEqual([
      ['2026-12-03', 2, false, 'Vi'],
      ['2026-12-03', 1, true, 'Garen'],
      ['2026-11-26', 2, true, 'Zac'],
      ['2026-11-26', 1, true, 'Zac'],
    ]);
    expect(ann.lines.map((l) => l.opponent?.player)).toEqual(['Gu', 'Fi', 'Jo', 'Fi']);
    expect(ann.lines.map((l) => l.goldDiff)).toEqual([0, 2680, 0, -1076]);
  });

  it('gives each game every stat for that game alone, support games included', () => {
    const [vi, garen, support] = ann.lines.map((l) => l.stats);
    expect(ann.lines.map((l) => [l.stats.player, l.stats.games, l.stats.wins])).toEqual([
      ['Ann', 1, 0],
      ['Ann', 1, 1],
      ['Ann', 1, 1],
      ['Ann', 1, 1],
    ]);
    // 10/0/4 with 12,680 gold in 30 minutes, on a team with 18 kills. No deaths counts as one.
    expect(garen).toMatchObject({ kda: 14, avgK: 10, avgD: 0, avgA: 4, csm: 5, gpm: 12_680 / 30, kp: 14 / 18, dmgShare: 0.2, dpm: 500 });
    expect(vi.kda).toBeCloseTo(4 / 6, 10);
    // All roles leaves most of a support game out; the game itself must not.
    expect(support).toMatchObject({ kda: 14 / 3, csm: 5, vspm: 3 });
    for (const r of ann.roles) {
      const own = ann.lines.filter((l) => l.line.role === r.role).map((l) => l.stats);
      for (const key of ['avgK', 'avgD', 'avgA'] as const) expect(own.reduce((s, x) => s + (x[key] ?? NaN), 0) / own.length).toBeCloseTo(r.stats[key] ?? NaN, 10);
    }
  });

  it('has the same rows as the Stats tables, one per role played in map order', () => {
    const row = (role: Role | null) => aggregate(sources.stats.nights, role).players.find((r) => r.player === 'Ann');
    expect(ann.all).toEqual(row(null));
    expect(ann.roles.map((r) => [r.role, r.main])).toEqual([
      ['top', true],
      ['jg', false],
      ['sp', false],
    ]);
    for (const r of ann.roles) expect(r.stats).toEqual(row(r.role));
    expect(ann.roles.reduce((s, r) => s + r.stats.games, 0)).toBe(ann.all?.games);
  });

  it('takes the scores from the ranking, for each role and overall', () => {
    const lines = scoreLines(sources.stats.nights);
    expect(ann.score).toEqual(rankPlayers(lines).find((r) => r.player === 'Ann'));
    for (const r of ann.roles) expect(r.score).toEqual(rankPlayers(lines, { role: r.role }).find((x) => x.player === 'Ann'));
  });

  it('groups champions, most played first then A to Z', () => {
    expect(ann.champions.map((c) => [c.champ, c.stats.games, c.stats.wins, c.stats.losses, c.roles])).toEqual([
      ['Zac', 2, 2, 0, ['top', 'sp']],
      ['Garen', 1, 1, 0, ['top']],
      ['Vi', 1, 0, 1, ['jg']],
    ]);
    // Totals, not an average of averages: (3 + 5 + 0 + 14) ÷ (2 + 3). No deaths counts as one.
    expect(ann.champions.map((c) => c.stats.kda)).toEqual([22 / 5, 14, 4 / 6]);
    const zac = ann.lines.filter((l) => l.line.champ === 'Zac').map((l) => l.score ?? NaN);
    expect(ann.champions[0].score).toBeCloseTo((zac[0] + zac[1]) / 2, 10);
  });

  it('has every stat for each champion, as the champion table on Stats works it out', () => {
    // Only Ann has played these, so the two must agree: Zac's support game counts in full in both.
    const { champs } = aggregate(sources.stats.nights);
    for (const c of ann.champions) {
      const { champ, players: by, ...rates } = champs.find((x) => x.champ === c.champ)!;
      expect(by.map(([p]) => p)).toEqual(['Ann']);
      expect(c.stats).toEqual({ player: 'Ann', champs: [[champ, rates.games]], ...rates });
    }
    expect(ann.champions[0].stats).toMatchObject({ csm: 5, vspm: 110 / 60, coreGames: 2 });
  });

  it('counts games and results with and against each player', () => {
    // Three games each with Cy, Di, Ed and Gu; Gu comes first for winning them all.
    expect(ann.teammates.slice(0, 2)).toEqual([
      { name: 'Gu', games: 3, won: 3, lost: 0 },
      { name: 'Cy', games: 3, won: 2, lost: 1 },
    ]);
    const mate = (n: string) => ann.teammates.find((r) => r.name === n);
    const foe = (n: string) => ann.opponents.find((r) => r.name === n);
    expect(foe('Gu')).toEqual({ name: 'Gu', games: 1, won: 0, lost: 1 });
    expect(mate('Fi')).toBeUndefined();
    expect(foe('Fi')).toEqual({ name: 'Fi', games: 4, won: 3, lost: 1 });
    expect(ann.opponents[0].name).toBe('Fi');
    expect(mate('Ann')).toBeUndefined();
    // Four games, four team-mates and five opponents in each.
    expect(ann.teammates.reduce((s, r) => s + r.games, 0)).toBe(16);
    expect(ann.opponents.reduce((s, r) => s + r.games, 0)).toBe(20);
  });

  it('lists the records they hold, and who shares them', () => {
    const held = new Map(ann.held.map((r) => [r.key, r]));
    expect(held.get('kda')).toEqual({ key: 'kda', flag: false, value: 14, games: [{ player: 'Ann', champ: 'Garen', date: '2026-12-03', game: 1 }], sharedWith: [] });
    expect(held.get('kills')).toMatchObject({ value: 10, sharedWith: ['Cy'] });
    expect(held.get('kills')?.games).toHaveLength(1);
    // Fi has the most deaths, and nobody has a penta.
    expect(held.has('deaths')).toBe(false);
    expect(held.has('penta')).toBe(false);
    expect(playerProfile('Fi', sources).held.map((r) => r.key)).toContain('deaths');
  });

  it('includes nights, sit-outs and roles', () => {
    expect(ann.ledger).toMatchObject({ nights: 2, games: 4, satOut: 1, main: 2, secondary: 1, offRole: 1, offMainRoles: { jg: 1, sp: 1 }, owed: true });
  });

  it('ranks only players with enough games', () => {
    const { nights } = sources.stats;
    const guest = game(3, 'blue', 'Star Gu Cy Di Ed', 'Fi Bo Hal Ivy Jo', { Star: { k: 30, d: 0, a: 10, cs: 400, gold: 30_000, dmg: 90_000 } });
    const more = { ...sources, stats: { nights: [{ ...nights[0], games: [...nights[0].games, guest] }, nights[1]] } };
    const star = playerProfile('Star', more);
    expect(star.score?.games).toBe(1);
    expect(star.rank).toBeNull();
    // Star's one great game takes nobody's place: the ten regulars fill 1st to 10th.
    const regulars = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Fi', 'Gu', 'Hal', 'Ivy', 'Jo'].map((n) => playerProfile(n, more).rank);
    expect(regulars.every((r) => r?.of === 10)).toBe(true);
    expect(Math.min(...regulars.map((r) => r?.place ?? NaN))).toBe(1);
  });

  it('handles a roster player with no games', () => {
    const p = playerProfile('New', sources);
    expect(p).toMatchObject({ known: true, lines: [], all: null, roles: [], champions: [], teammates: [], opponents: [], held: [], score: null, rank: null });
    expect(p.player?.mains).toEqual(['mid']);
    expect(p.ledger).toMatchObject({ nights: 0, games: 0, satOut: 0 });
    // Only ever sat out: still no games, but the sit-outs show.
    expect(playerProfile('Benched', sources).ledger).toMatchObject({ nights: 1, games: 0, satOut: 2 });
  });

  it('handles a guest who is not on the roster', () => {
    const p = playerProfile('Gu', sources);
    expect(p).toMatchObject({ known: true, player: null });
    expect(p.lines).toHaveLength(4);
    expect(p.roles.map((r) => r.main)).toEqual([false]);
    expect(p.ledger).toMatchObject({ nights: 2, games: 4, owed: false });
  });

  it('knows a guest from the saved games alone', () => {
    const saved = { ...sources, records: { nights: [{ date: '2026-12-10', games: [{ blue: [{ name: 'Zed', role: 'top' as const }], red: [], out: [] }] }] } };
    expect(playerProfile('Zed', saved)).toMatchObject({ known: true, lines: [], ledger: { nights: 1, games: 1 } });
  });

  it('handles a name nobody has', () => {
    expect(playerProfile('Nobody', sources)).toMatchObject({ known: false, player: null, lines: [], all: null, roles: [], held: [], rank: null, ledger: null });
    // Names are matched whole and as written.
    expect(playerProfile('ann', sources).known).toBe(false);
  });
});

describe('profileNames', () => {
  it('is the roster in order, then the guests A to Z', () => {
    expect(profileNames(sources.stats, players)).toEqual(['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'New', 'Benched', 'Fi', 'Gu', 'Hal', 'Ivy', 'Jo']);
  });
});

describe('how numbers are written', () => {
  it('signs differences', () => {
    expect([2680, -1076, 0, -0.2, null].map(signed)).toEqual(['+2,680', '\u22121,076', '0', '0', '–']);
  });
  it('writes places', () => {
    expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
  });
});
