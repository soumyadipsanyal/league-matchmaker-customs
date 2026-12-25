/// <reference path="../src/vite-env.d.ts" />
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FaceOff } from '../src/components/FaceOff.tsx';
import { SwapBar } from '../src/components/SwapBar.tsx';
import { createMatchmaker, type MatchResult } from '../src/engine/matchmaker.ts';
import { slotsFor } from '../src/engine/rating.ts';
import { makeRng, randInt } from '../src/engine/rng.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import { otId, type Player } from '../src/lib/roster.ts';
import { beforeSwaps, canSwap, champsFor, owedAfter, swapPlayers, undoSwap } from '../src/lib/swap.ts';
import { gameView, teamsToText, validTeams, type Teams, type TeamsGame } from '../src/lib/teams.ts';
import { TeamsScreen } from '../src/screens/TeamsScreen.tsx';
import { player, syntheticRoster } from './helpers.ts';

// Made-up players throughout. A to J play, K and L sit out.
const NAMES = [...'ABCDEFGHIJKL'];
const ALL_MAINS = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
const PEOPLE = new Map(
  NAMES.map((name, i) => [
    name,
    // B has a one-trick mid and L one at top.
    player(name, 1 + i * 0.7, ALL_MAINS, name === 'B' ? [{ key: 'Zed', role: 'mid', rating: 9 }] : name === 'L' ? [{ key: 'Garen', role: 'top', rating: 9 }] : []),
  ]),
);
const ALLOWED = [otId('B', 'Zed'), otId('L', 'Garen')];
const champFor = champsFor(PEOPLE, ALLOWED);
const side = (names: string) => [...names].map((name, k) => ({ name, role: ROLES[k], champ: null }));
const GAME: TeamsGame = { blue: side('ABCDE'), red: side('FGHIJ'), out: ['K', 'L'] };
const teams = (games: TeamsGame[], more: Partial<Teams> = {}): Teams => ({ games, players: NAMES, allowed: ALLOWED, adjust: {}, priority: [], seq: 1, ...more });

/** Where someone is: "blue top", or "out". */
const seat = (g: TeamsGame, name: string) => {
  for (const s of ['blue', 'red'] as const) for (const p of g[s]) if (p.name === name) return `${s} ${p.role}`;
  return g.out.includes(name) ? 'out' : 'nowhere';
};
/** Just the lineup, without the swaps. */
const lineup = ({ blue, red, out }: TeamsGame) => ({ blue, red, out });
const swap = (g: TeamsGame, ...pairs: string[]) => pairs.reduce((x, [a, b]) => swapPlayers(x, a, b, champFor), g);

describe('swapping two players by hand', () => {
  it('has any two trade places and leaves everyone else alone', () => {
    for (const a of NAMES) {
      for (const b of NAMES) {
        const after = swapPlayers(GAME, a, b, champFor);
        if (a === b || (GAME.out.includes(a) && GAME.out.includes(b))) {
          expect(canSwap(GAME, a, b)).toBe(false);
          expect(after).toBe(GAME);
          continue;
        }
        expect(canSwap(GAME, a, b)).toBe(true);
        expect([seat(after, a), seat(after, b)]).toEqual([seat(GAME, b), seat(GAME, a)]);
        for (const other of NAMES) if (other !== a && other !== b) expect(seat(after, other)).toBe(seat(GAME, other));
        // Roles stay in order on both sides, and the bench in name order.
        for (const s of ['blue', 'red'] as const) expect(after[s].map((p) => p.role)).toEqual(ROLES);
        expect(after.out).toEqual([...after.out].sort());
        expect(after.swaps).toEqual([[a, b]]);
      }
    }
    expect(GAME.swaps).toBeUndefined();
  });

  it("won't swap someone who isn't here", () => {
    expect(canSwap(GAME, 'A', 'Zoe')).toBe(false);
    expect(swapPlayers(GAME, 'Zoe', 'A', champFor)).toBe(GAME);
  });

  it('gives and takes away one-tricks with the role', () => {
    const mid = swap(GAME, 'BC');
    expect(mid.blue[2]).toEqual({ name: 'B', role: 'mid', champ: 'Zed' });
    expect(mid.blue[1]).toEqual({ name: 'C', role: 'jg', champ: null });
    expect(swap(mid, 'BD').blue[3]).toEqual({ name: 'B', role: 'adc', champ: null });
    expect(swap(GAME, 'LF').red[0]).toEqual({ name: 'L', role: 'top', champ: 'Garen' });
    // Only one-tricks allowed tonight.
    expect(swapPlayers(GAME, 'B', 'C', champsFor(PEOPLE, [])).blue[2].champ).toBeNull();
  });

  it('undoes one at a time, and swapping the same two straight back is undoing', () => {
    const one = swap(GAME, 'AF');
    const two = swap(one, 'AK');
    expect(two.swaps).toEqual([['A', 'F'], ['A', 'K']]);
    expect(undoSwap(two, champFor)).toEqual(one);
    expect(swap(two, 'KA')).toEqual(one);
    expect(lineup(undoSwap(one, champFor))).toEqual(GAME);
    expect(undoSwap(one, champFor).swaps).toEqual([]);
    expect(undoSwap(GAME, champFor)).toBe(GAME);
  });

  it("finds the team maker's own game again after any number of swaps", () => {
    const rng = makeRng(5);
    for (let run = 0; run < 50; run++) {
      let g = GAME;
      for (let i = 0; i < 8; i++) g = swapPlayers(g, NAMES[randInt(rng, 12)], NAMES[randInt(rng, 12)], champFor);
      expect(lineup(beforeSwaps(g, champFor))).toEqual(GAME);
    }
    expect(lineup(beforeSwaps(GAME))).toEqual(GAME);
  });

  it('shows up in the copied text', () => {
    const text = teamsToText(teams([swap(GAME, 'AK')]), PEOPLE);
    expect(text).toMatch(/Top: K/);
    expect(text).toMatch(/A and L/);
  });
});

describe('swaps kept on this device', () => {
  const names = new Set(NAMES);
  const reload = (g: unknown) => validTeams(JSON.parse(JSON.stringify(teams([g as TeamsGame]))), names)!.games[0];

  it('come back as they were', () => {
    const g = { ...swap(GAME, 'AF', 'BK'), saved: 'some lineup' };
    expect(reload(g)).toEqual(g);
    expect(reload(GAME)).toEqual(GAME);
  });

  it('are dropped if they make no sense, keeping the teams', () => {
    for (const swaps of ['AB', [['A']], [['A', 'A']], [['A', 'Zoe']], [['A', 'B'], null], { 0: ['A', 'B'] }]) {
      expect(reload({ ...GAME, swaps, saved: 7 }), JSON.stringify(swaps)).toEqual(GAME);
    }
  });
});

describe('agreeing with the team maker', () => {
  const drop = 0.15;
  /** Fourteen players, a few with one-tricks. */
  const roster: Player[] = syntheticRoster(14, 21).map((p, i) =>
    i % 3 ? p : { ...p, ot: p.roles.map((role, k) => ({ champ: `C${k}`, key: `C${k}`, role })), otRating: Object.fromEntries(p.roles.map((_, k) => [`C${k}`, 6 + k])) },
  );
  const byName = new Map(roster.map((p) => [p.name, p]));
  const allowed = roster.flatMap((p) => p.ot.map((o) => otId(p.name, o.key)));
  const make = (seed: number, priority: string[]): MatchResult =>
    createMatchmaker()({
      players: roster.map((p) => ({ name: p.name, slots: slotsFor(p, new Set(allowed), drop) })),
      games: 3,
      mode: 'shuffle',
      seed,
      avoid: [],
      priority,
      sitOrder: roster.map((p) => p.name),
      timeBudgetMs: 200,
    });

  it('on one-tricks, and on who is first in line for a main role next', () => {
    let owedSomeone = false;
    let onOneTrick = false;
    for (const [seed, priority] of [[1, []], [2, ['P01', 'P02', 'P14']], [3, ['P05']]] as const) {
      const made = make(seed, [...priority]);
      for (const g of made.games) {
        for (const p of [...g.blue, ...g.red]) {
          expect(champsFor(byName, allowed)(p.name, p.role), `${p.name} ${p.role}`).toBe(p.champ);
          onOneTrick ||= p.champ !== null;
        }
      }
      expect(owedAfter({ games: made.games, priority: [...priority] }, byName)).toEqual([...made.owed].sort());
      owedSomeone ||= made.owed.length > 0;
    }
    expect(owedSomeone && onOneTrick).toBe(true);
  });

  it('counts someone swapped off their main role as first in line, and the one who took it as not', () => {
    const people = new Map([...PEOPLE, ['A', player('A', 5, { top: 0, jg: 1 })], ['B', player('B', 5, { jg: 0, top: 1 })]]);
    expect(owedAfter({ games: [GAME], priority: ['B', 'K'] }, people)).toEqual(['K']);
    expect(owedAfter({ games: [swap(GAME, 'AB')], priority: [] }, people)).toEqual(['A', 'B']);
    // Swapped in game 1, back on main in game 2.
    expect(owedAfter({ games: [swap(GAME, 'AB'), GAME], priority: [] }, people)).toEqual([]);
  });
});

describe('the Teams tab', () => {
  /** What each level of unlocking gives the screen. */
  const LEVELS = {
    locked: { rated: null, organiser: false },
    'normal password': { rated: PEOPLE, organiser: false },
    organiser: { rated: PEOPLE, organiser: true },
  };
  const nothing = () => {};
  const shown = (t: Teams, level: keyof typeof LEVELS, more: Partial<ComponentProps<typeof TeamsScreen>> = {}) =>
    renderToStaticMarkup(
      createElement(TeamsScreen, {
        ...LEVELS[level],
        teams: t,
        pub: PEOPLE,
        drop: 0.15,
        gameIndex: 0,
        onGame: nothing,
        onShuffle: nothing,
        onSwap: nothing,
        onUndoSwap: nothing,
        busy: false,
        notice: '',
        savedAs: 0,
        nextSave: 1,
        updates: 0,
        saveStatus: null,
        onSave: nothing,
        onUpdate: nothing,
        ...more,
      }),
    ).replace(/<!-- -->/g, '');
  /** Two swaps: one between the teams, one with the bench. */
  const swapped = teams([swap(GAME, 'AF', 'BK')]);

  it.each(['locked', 'normal password'] as const)('shows the teams as they are, and nothing about swapping: %s', (level) => {
    for (const html of [shown(teams([GAME]), level), shown(swapped, level), shown(swapped, level, { updates: 2 })]) {
      expect(html).not.toMatch(/swap|by hand|undo|sw-|Update game|Save as/i);
    }
    const html = shown(swapped, level);
    expect(html).toContain('Top: F for blue, A for red. Jungle: K for blue, G for red.');
    expect(html).toContain('Sitting out: B and L');
    expect(html).toContain('<li>B and L sit out this game.</li>');
  });

  it('gives no numbers away while locked, and only the ones now with the normal password', () => {
    expect(shown(swapped, 'locked')).not.toMatch(/Gap|Balance score|\d\.\d/);
    expect(shown(swapped, 'normal password')).toMatch(/Balance score \d/);
    expect(shown(swapped, 'normal password')).not.toMatch(/Balance score [\d.]+, was/);
  });

  it('offers the organiser to swap, and says nothing about swaps until there are any', () => {
    const html = shown(teams([GAME]), 'organiser');
    expect(html).toContain('>Swap players<');
    expect(html).not.toMatch(/by hand|>Undo/);
  });

  it('lists the swaps with an Undo, and says who the draw had', () => {
    const html = shown(swapped, 'organiser');
    expect(html).toContain('Swapped by hand: A and F; B and K.');
    expect(html).toContain('>Undo last<');
    expect(html).toContain('<li>B and L sit out this game. That was changed by hand: the draw had K and L.</li>');
    expect(shown(teams([swap(GAME, 'AF')]), 'organiser')).toContain('>Undo<');
  });

  it('shows the balance before and after', () => {
    const html = shown(swapped, 'organiser');
    const now = gameView(swapped.games[0], PEOPLE, 0.15)!.numbers;
    const before = gameView(GAME, PEOPLE, 0.15)!.numbers;
    const two = (n: number) => String(Number(n.toFixed(2)));
    expect(now.teamGap).not.toBeCloseTo(before.teamGap, 3);
    const words = html.replace(/<[^>]+>/g, '');
    const [, gap, wasGap, score, wasScore] = /Gap ([\d.]+), was ([\d.]+)\. Balance score ([\d.]+), was ([\d.]+) \(lower is fairer\)/.exec(words)!;
    expect([gap, wasGap, score, wasScore].map((n) => two(Number(n)))).toEqual([now.teamGap, before.teamGap, now.score, before.score].map(two));
  });

  it('can correct a game saved before the swap, or save it as another', () => {
    const plain = shown(swapped, 'organiser', { nextSave: 3 });
    expect(plain).toContain('>Save as game 3<');
    expect(plain).not.toContain('Update game');
    const html = shown(swapped, 'organiser', { nextSave: 3, updates: 2 });
    expect(html).toContain('>Update game 2<');
    expect(html).toContain('>Save as game 3<');
    expect(html).toContain('You saved this as game 2 before changing it.');
  });
});

describe('swapping mode', () => {
  const faceOff = (g: TeamsGame, picked: string | null) =>
    renderToStaticMarkup(createElement(FaceOff, { game: g, view: null, pub: PEOPLE, champName: () => '', pick: { picked, disabled: false, onPick: () => {} } }));

  it('makes a button of everyone, playing or sitting out, and marks the one picked', () => {
    const html = faceOff(GAME, 'K');
    expect(html.match(/<button/g)).toHaveLength(12);
    expect(html).toContain('aria-label="A, top for blue"');
    expect(html).toContain('aria-label="J, support for red"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="K, sitting out" aria-pressed="true"/);
    // With nobody on the bench, just the ten.
    const ten = faceOff({ ...GAME, out: [] }, null);
    expect(ten.match(/<button/g)).toHaveLength(10);
    expect(ten).toContain('Nobody sits out this game.');
  });

  it('says what to tap next', () => {
    const bar = (g: TeamsGame, picked: string | null) =>
      renderToStaticMarkup(
        createElement(SwapBar, { teams: teams([g]), gameIndex: 0, pub: PEOPLE, swapping: true, picked, now: null, before: null, disabled: false, onUndo: () => {} }),
      );
    expect(bar(GAME, null)).toContain('Tap two players and they trade places. Anyone sitting out can come in too.');
    expect(bar({ ...GAME, out: [] }, null)).not.toContain('sitting out');
    expect(bar(GAME, 'A')).toContain('Now tap who A trades places with, or A again to cancel.');
    expect(bar(GAME, null)).not.toContain('Undo');
  });

  it("doesn't call a choice made by hand a last resort", () => {
    const people = new Map([...PEOPLE, ['A', player('A', 5, { top: 0 })]]);
    const html = (g: TeamsGame) => renderToStaticMarkup(createElement(FaceOff, { game: g, view: null, pub: people, champName: () => '' })).replace(/<!-- -->/g, '');
    const [a, b, ...rest] = GAME.blue;
    expect(html({ ...GAME, blue: [{ ...a, name: 'B' }, { ...b, name: 'A' }, ...rest] })).toContain('Last resort: A (jungle) is in a role they don&#x27;t list.');
    expect(html(swap(GAME, 'AB'))).toContain('>A (jungle) is in a role they don&#x27;t list.');
  });
});
