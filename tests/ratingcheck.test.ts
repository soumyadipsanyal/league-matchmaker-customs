import { describe, expect, it } from 'vitest';
import { CLOSE_GAP, fairness, laneEdges, rateGame, rateGames } from '../src/lib/ratingcheck.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import type { Player } from '../src/lib/roster.ts';
import type { StatGame, StatLine } from '../src/lib/stats.ts';
import { player } from './helpers.ts';

const DROP = 0.1;

// Made-up players. Each mains one role; Ann can also play mid (one step down)
// and one-tricks Master Yi in the jungle only.
const everyone: Player[] = [
  player('Ann', 6, { jg: 0, mid: 1 }, [{ key: 'MasterYi', role: 'jg', rating: 9 }]),
  player('Bo', 5, { top: 0 }),
  player('Cy', 5, { mid: 0, jg: 1 }),
  player('Di', 5, { adc: 0 }),
  player('Ed', 5, { sp: 0 }),
  player('Fi', 5, { top: 0 }),
  player('Gu', 6, { jg: 0, mid: 1 }),
  player('Hal', 5, { mid: 0, jg: 1 }),
  player('Ivy', 5, { adc: 0 }),
  player('Jo', 5, { sp: 0 }),
];
const rated = new Map(everyone.map((p) => [p.name, p]));

/** Players in role order (top, jg, mid, adc, sp), all on Garen unless told otherwise. */
const side = (names: string[], champs: Record<string, string> = {}): StatLine[] =>
  names.map((name, i) => ({ player: name, champ: champs[name] ?? 'Garen', role: ROLES[i], k: 1, d: 1, a: 1, cs: 100, gold: 10_000 }));

const BLUE = ['Bo', 'Ann', 'Cy', 'Di', 'Ed'];
const RED = ['Fi', 'Gu', 'Hal', 'Ivy', 'Jo'];
const game = (over: Partial<StatGame> = {}): StatGame => ({ game: 1, duration: '30:00', winner: 'blue', blue: side(BLUE), red: side(RED), ...over });
const rate = (g: StatGame, players = rated) => rateGame('2026-11-26', g, players, DROP);

describe('rating a game', () => {
  it('adds up each side in the roles played', () => {
    const r = rate(game())!;
    expect(r).toMatchObject({ date: '2026-11-26', game: 1, winner: 'blue', blue: 26, red: 26, gap: 0, favourite: null, favouriteWon: null });
    expect(r.lanes.jg).toEqual({ bluePlayer: 'Ann', blue: 6, redPlayer: 'Gu', red: 6 });
    // Off their main role, one step down: 6 × 0.9 and 5 × 0.9.
    const swapped = rate(game({ blue: side(['Bo', 'Cy', 'Ann', 'Di', 'Ed']) }))!;
    expect(swapped.lanes.mid.blue).toBeCloseTo(5.4, 10);
    expect(swapped.lanes.jg.blue).toBeCloseTo(4.5, 10);
    expect(swapped.blue).toBeCloseTo(24.9, 10);
  });

  it('goes by the role of each line, not its place in the list', () => {
    const r = rate(game({ blue: side(BLUE).reverse() }))!;
    expect(r.lanes.top.bluePlayer).toBe('Bo');
    expect(r.blue).toBe(26);
  });

  it('counts a one-trick only on the right champion in the right role', () => {
    const onYi = { Ann: 'Master Yi' };
    expect(rate(game({ blue: side(BLUE, onYi) }))!.lanes.jg.blue).toBe(9);
    expect(rate(game({ blue: side(BLUE, { Ann: 'Lee Sin' }) }))!.lanes.jg.blue).toBe(6);
    expect(rate(game({ blue: side(['Bo', 'Cy', 'Ann', 'Di', 'Ed'], onYi) }))!.lanes.mid.blue).toBeCloseTo(5.4, 10);
    // Somebody else on the same champion.
    expect(rate(game({ red: side(RED, { Gu: 'Master Yi' }) }))!.lanes.jg.red).toBe(6);
  });

  it('names the favourite and whether they won', () => {
    const blue = side(BLUE, { Ann: 'Master Yi' });
    expect(rate(game({ blue }))).toMatchObject({ gap: 3, favourite: 'blue', favouriteWon: true });
    expect(rate(game({ blue, winner: 'red' }))).toMatchObject({ gap: 3, favourite: 'blue', favouriteWon: false });
    expect(rate(game({ blue: side(RED), red: blue, winner: 'red' }))).toMatchObject({ gap: 3, favourite: 'red', favouriteWon: true });
  });

  it('calls a gap of CLOSE_GAP but nothing under it', () => {
    const withBo = (rating: number) => new Map(rated).set('Bo', player('Bo', rating, { top: 0 }));
    expect(rate(game(), withBo(5 + CLOSE_GAP))!.favourite).toBe('blue');
    expect(rate(game(), withBo(5 + CLOSE_GAP - 0.01))).toMatchObject({ favourite: null, favouriteWon: null });
    // Really 0.5, but adding these decimals comes out a hair under it.
    const fractions = withBo(1.7).set('Fi', player('Fi', 1.2, { top: 0 })).set('Ann', player('Ann', 6.6, { jg: 0 })).set('Gu', player('Gu', 6.6, { jg: 0 }));
    expect(rate(game(), fractions)!.gap).toBeLessThan(CLOSE_GAP);
    expect(rate(game(), fractions)!.favourite).toBe('blue');
  });

  it("can't rate a game with an unknown player, or a role missing or doubled", () => {
    expect(rate(game({ blue: side(['Bo', 'Ann', 'Cy', 'Di', 'Guest']) }))).toBeNull();
    const noRole = side(BLUE);
    delete noRole[2].role;
    expect(rate(game({ blue: noRole }))).toBeNull();
    const doubled = side(RED).map((l, i) => (i === 4 ? { ...l, role: 'adc' as Role } : l));
    expect(rate(game({ red: doubled }))).toBeNull();
    expect(rate(game({ red: side(RED).slice(0, 4) }))).toBeNull();
  });
});

describe('rating every game', () => {
  const unknown = game({ game: 2, red: side(['Fi', 'Gu', 'Hal', 'Ivy', 'Guest']) });

  it('goes oldest first and counts the games it had to skip', () => {
    const nights = [
      { date: '2026-12-03', games: [game({ game: 3 }), unknown, game()] },
      { date: '2026-11-26', games: [game()] },
    ];
    const { games, skipped } = rateGames(nights, rated, DROP);
    expect(games.map((g) => `${g.date} ${g.game}`)).toEqual(['2026-11-26 1', '2026-12-03 1', '2026-12-03 3']);
    expect(skipped).toBe(1);
    // The nights passed in are left as they were.
    expect(nights.map((n) => n.date)).toEqual(['2026-12-03', '2026-11-26']);
    expect(nights[0].games.map((g) => g.game)).toEqual([3, 2, 1]);
  });

  it('sums up how fair the games were', () => {
    const blue = side(BLUE, { Ann: 'Master Yi' });
    const nights = [{ date: '2026-11-26', games: [game(), game({ game: 2, blue }), game({ game: 3, blue, winner: 'red' })] }];
    expect(fairness(rateGames(nights, rated, DROP).games)).toEqual({ games: 3, called: 2, favouriteWon: 1, averageGap: 2 });
    expect(fairness([])).toEqual({ games: 0, called: 0, favouriteWon: 0, averageGap: 0 });
  });
});

describe('lane edges', () => {
  // Ann: jungle on Master Yi (9 v 6), then mid (5.4 v Hal's 5).
  const { games } = rateGames(
    [
      {
        date: '2026-11-26',
        games: [game({ blue: side(BLUE, { Ann: 'Master Yi' }) }), game({ game: 2, blue: side(['Bo', 'Cy', 'Ann', 'Di', 'Ed']) })],
      },
    ],
    rated,
    DROP,
  );

  it("averages a player's edge over everyone they laned against", () => {
    const edges = laneEdges(games);
    expect(edges.size).toBe(10);
    expect(edges.get('Ann')!.games).toBe(2);
    expect(edges.get('Ann')!.edge).toBeCloseTo((3 + 0.4) / 2, 10);
    // Gu: 6 v 9, then 6 v Cy's 4.5.
    expect(edges.get('Gu')!.edge).toBeCloseTo((-3 + 1.5) / 2, 10);
    expect(edges.get('Bo')).toEqual({ games: 2, edge: 0 });
    expect(laneEdges(games, null)).toEqual(edges);
  });

  it('counts only games in the role when given one', () => {
    const mid = laneEdges(games, 'mid');
    expect([...mid.keys()].sort()).toEqual(['Ann', 'Cy', 'Hal']);
    expect(mid.get('Ann')!.games).toBe(1);
    expect(mid.get('Ann')!.edge).toBeCloseTo(0.4, 10);
    expect(mid.get('Hal')).toMatchObject({ games: 2 });
    expect(mid.get('Hal')!.edge).toBeCloseTo(-0.2, 10);
  });

  it('is empty with no games', () => {
    expect(laneEdges([]).size).toBe(0);
  });
});
