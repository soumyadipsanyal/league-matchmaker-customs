import { describe, expect, it } from 'vitest';
import { sitOutOutlook } from '../src/lib/ledger.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import type { PublicPlayer } from '../src/lib/roster.ts';
import { swapPlayers } from '../src/lib/swap.ts';
import { sitOutSentences, swapWarnings, teamNotes, type TeamNote } from '../src/lib/teamnotes.ts';
import type { Teams, TeamsGame } from '../src/lib/teams.ts';

// Made-up players throughout: A to E and F to J are at home in role order, K and L are spare.
const pub = (name: string, mains: Role[], secondary?: Role[]): PublicPlayer => ({
  name,
  roles: [...mains, ...(secondary ?? [])],
  mains,
  ...(secondary ? { secondary } : {}),
  ot: [],
});
const roster = new Map(
  [
    pub('A', ['top']),
    pub('B', ['jg']),
    pub('C', ['mid'], ['top']),
    pub('D', ['adc']),
    pub('E', ['sp']),
    pub('F', ['top']),
    pub('G', ['jg']),
    pub('H', ['mid']),
    pub('I', ['adc', 'sp']),
    pub('J', ['sp']),
    pub('K', ['top']),
    pub('L', ['mid']),
    pub('Blank', []), // no roles set
  ].map((p) => [p.name, p]),
);

/** Each side is five names in role order. */
const game = (blue: string, red: string, out: string[] = []): TeamsGame => ({
  blue: blue.split(' ').map((name, k) => ({ name, role: ROLES[k], champ: null })),
  red: red.split(' ').map((name, k) => ({ name, role: ROLES[k], champ: null })),
  out,
});
const HOME = game('A B C D E', 'F G H I J');
const teams = (games: TeamsGame[], more: Partial<Teams> = {}): Teams => ({
  games,
  players: [...new Set(games.flatMap((g) => [...g.blue, ...g.red].map((p) => p.name).concat(g.out)))],
  allowed: [],
  adjust: {},
  priority: [],
  seq: 1,
  ...more,
});
const texts = (notes: TeamNote[], kind: TeamNote['kind']) => notes.filter((n) => n.kind === kind).map((n) => n.text);

describe('notes on a game', () => {
  it('says nothing when everyone plays, on a main role', () => {
    expect(teamNotes(teams([HOME]), 0, roster)).toEqual([]);
  });

  it('says nothing about a game that is not there', () => {
    expect(teamNotes(teams([HOME]), 1, roster)).toEqual([]);
  });

  it('says who sits out and how it was decided', () => {
    const t = teams([
      { ...HOME, out: ['K'] },
      { ...HOME, out: ['K', 'L'] },
    ]);
    expect(teamNotes(t, 0, roster)).toEqual([
      { kind: 'out', text: 'K sits out this game. That was drawn before the teams were made: fewest sit-outs first, then a fair draw.' },
    ]);
    expect(texts(teamNotes(t, 1, roster), 'out')).toEqual([
      'K and L sit out this game. That was drawn before the teams were made: fewest sit-outs first, then a fair draw. Nobody sits out twice before everyone has once.',
    ]);
  });

  it('tells a secondary role from an off-role', () => {
    // A and C swapped: top is C's secondary role, mid is nothing to A.
    expect(teamNotes(teams([game('C B A D E', 'F G H I J')]), 0, roster)).toEqual([
      { kind: 'off', text: 'C is on top, a secondary role.' },
      { kind: 'off', text: 'A is on mid, an off-role.' },
    ]);
  });

  it('never calls a player with no main roles, or one not on the roster, off main', () => {
    const t = teams([game('Blank B C D Guest', 'F G H I J'), game('A Blank C D Guest', 'F G H I J')], { priority: ['Blank', 'Guest'] });
    expect(teamNotes(t, 0, roster)).toEqual([]);
    expect(teamNotes(t, 1, roster)).toEqual([]);
  });

  it('counts earlier times in the same off-role, from before and from this set', () => {
    const swapped = game('H B C D E', 'F G A I J'); // H on top, A on mid
    const t = teams([swapped, HOME, swapped], { roleCounts: { A: { mid: 1, jg: 4 }, H: { jg: 2 } } });
    expect(texts(teamNotes(t, 0, roster), 'off')).toEqual(['H is on top, an off-role.', 'A is on mid, an off-role (the 2nd time there lately).']);
    expect(texts(teamNotes(t, 2, roster), 'off')).toEqual([
      'H is on top, an off-role (the 2nd time there lately).',
      'A is on mid, an off-role (the 3rd time there lately).',
    ]);
    const often = (mid: number) => texts(teamNotes(teams([swapped], { roleCounts: { A: { mid } } }), 0, roster), 'off')[1];
    expect(often(3)).toContain('the 4th time');
    expect(often(10)).toContain('the 11th time');
    expect(often(20)).toContain('the 21st time');
  });

  it('does not count repeats of a secondary role', () => {
    const t = teams([game('C B A D E', 'F G H I J')], { roleCounts: { C: { top: 3 } } });
    expect(texts(teamNotes(t, 0, roster), 'off')[0]).toBe('C is on top, a secondary role.');
  });
});

describe('requested roles', () => {
  it('has one note per player playing their request, main role or not', () => {
    const t = teams([game('A B C D E', 'I G H F J', ['K'])], { locks: { I: 'top', D: 'adc', K: 'top' } });
    const notes = teamNotes(t, 0, roster);
    expect(texts(notes, 'request')).toEqual(['D plays ADC by request.', 'I plays top by request.']);
    // F was moved to make room, and is the only one off main without asking.
    expect(texts(notes, 'off')).toEqual(['F is on ADC, an off-role.']);
  });

  it('leaves being first in line to the request', () => {
    const t = teams([game('A B C D E', 'I G H F J')], { locks: { I: 'top', D: 'adc' }, priority: ['I', 'D'] });
    expect(texts(teamNotes(t, 0, roster), 'owed')).toEqual([]);
    expect(texts(teamNotes(t, 0, roster), 'request')).toHaveLength(2);
  });

  it('still owes a main role to someone whose request was off it', () => {
    const t = teams([game('A B C D E', 'I G H F J'), HOME], { locks: { I: 'top' } });
    expect(texts(teamNotes(t, 1, roster), 'owed')).toContain('I was off main last game, so was first in line: back on ADC.');
  });
});

describe('first in line for a main role', () => {
  const SWAPPED = game('B A C D E', 'F G H I J'); // A on jungle, B on top

  it('starts from who was owed when the teams were made', () => {
    expect(teamNotes(teams([HOME], { priority: ['B'] }), 0, roster)).toEqual([
      { kind: 'owed', text: 'B was off main last game, so was first in line: back on jungle.' },
    ]);
  });

  it('says so when it could not be done, once', () => {
    expect(teamNotes(teams([SWAPPED], { priority: ['A'] }), 0, roster)).toEqual([
      { kind: 'owed', text: 'A is off main two games running: the team maker found no reasonable lineup that avoided it.' },
      { kind: 'off', text: 'B is on top, an off-role.' },
    ]);
  });

  it('walks the games before: off main is owed next game, on main is not', () => {
    const t = teams([SWAPPED, HOME, SWAPPED], { priority: ['H'] });
    expect(texts(teamNotes(t, 0, roster), 'owed')).toEqual(['H was off main last game, so was first in line: back on mid.']);
    // H got theirs in game 1, so it's A and B now.
    expect(texts(teamNotes(t, 1, roster), 'owed')).toEqual([
      'A was off main last game, so was first in line: back on top.',
      'B was off main last game, so was first in line: back on jungle.',
    ]);
    // Both were back on main in game 2: off again in game 3, but not two running.
    expect(texts(teamNotes(t, 2, roster), 'owed')).toEqual([]);
    expect(texts(teamNotes(t, 2, roster), 'off')).toHaveLength(2);
  });

  it('keeps someone in line while they sit out', () => {
    const t = teams([
      game('B A C D E', 'F G H I J', ['K']),
      game('K B C D E', 'F G H I J', ['A']), // B gets jungle back, A sits out
      game('A B C D E', 'K G H I J', ['F']),
    ]);
    expect(teamNotes(t, 1, roster).map((n) => n.text).join(' ')).not.toContain('A was');
    expect(texts(teamNotes(t, 2, roster), 'owed')).toEqual(['A was off main in the last game they played, so was first in line: back on top.']);
  });

  it('knows from the record who sat out the game before the first', () => {
    const t = teams([HOME], { priority: ['A', 'B'], history: { satOut: {}, lastOut: ['A'] } });
    expect(texts(teamNotes(t, 0, roster), 'owed')).toEqual([
      'A was off main in the last game they played, so was first in line: back on top.',
      'B was off main last game, so was first in line: back on jungle.',
    ]);
  });

  it('leaves out anyone in line who is not playing this game', () => {
    expect(texts(teamNotes(teams([{ ...HOME, out: ['K'] }], { priority: ['K'] }), 0, roster), 'owed')).toEqual([]);
  });

  it('counts a secondary role as off main', () => {
    const t = teams([game('C B A D E', 'F G H I J')], { priority: ['C'] });
    expect(texts(teamNotes(t, 0, roster), 'owed')).toEqual(['C is off main two games running: the team maker found no reasonable lineup that avoided it.']);
    expect(texts(teamNotes(t, 0, roster), 'off')).toEqual(['A is on mid, an off-role.']);
  });
});

it('lists sit-outs, requests, first in line, then off-roles', () => {
  const t = teams([game('B A C D E', 'F G H I J', ['K'])], { locks: { J: 'sp' }, priority: ['H'] });
  expect(teamNotes(t, 0, roster).map((n) => n.kind)).toEqual(['out', 'request', 'owed', 'off', 'off']);
});

/** Swaps pairs of players by hand: 'AB' has A and B trade places. */
const byHand = (g: TeamsGame, ...pairs: string[]) => pairs.reduce((x, [a, b]) => swapPlayers(x, a, b, () => null), g);

describe('notes after a swap by hand', () => {
  const DRAWN = 'That was drawn before the teams were made: fewest sit-outs first, then a fair draw.';
  const RULE = ' Nobody sits out twice before everyone has once.';

  it('says who the draw had when the bench was changed, to the organiser only', () => {
    const t = teams([byHand({ ...HOME, out: ['K'] }, 'AK'), { ...HOME, out: ['L'] }]);
    expect(texts(teamNotes(t, 0, roster, true), 'out')).toEqual(['A sits out this game. That was changed by hand: the draw had K.']);
    // Everyone else just sees who sits out, and no reason that isn't true.
    expect(texts(teamNotes(t, 0, roster), 'out')).toEqual(['A sits out this game.']);
    // Game 2 was drawn, but the rule may not hold for the night any more.
    for (const organiser of [true, false]) expect(texts(teamNotes(t, 1, roster, organiser), 'out')).toEqual([`L sits out this game. ${DRAWN}`]);
  });

  it('leaves the draw alone when only the teams were changed', () => {
    const t = teams([byHand({ ...HOME, out: ['K'] }, 'AF'), byHand({ ...HOME, out: ['L'] }, 'BL', 'BL', 'CD')]);
    for (const organiser of [true, false]) {
      expect(texts(teamNotes(t, 0, roster, organiser), 'out')).toEqual([`K sits out this game. ${DRAWN}`]);
      expect(texts(teamNotes(t, 1, roster, organiser), 'out')).toEqual([`L sits out this game. ${DRAWN}${RULE}`]);
    }
  });

  it("gives the team maker's reasons only for what it decided", () => {
    // As made, A and B are owed their main roles and get them.
    const t = teams([HOME], { priority: ['A', 'B'] });
    expect(texts(teamNotes(t, 0, roster), 'owed')).toHaveLength(2);
    // Swapped with each other, they're off main two games running, but not because no lineup avoided it.
    const swapped = teams([byHand(HOME, 'AB')], { priority: ['A', 'B'] });
    expect(teamNotes(swapped, 0, roster)).toEqual([
      { kind: 'off', text: 'B is on top, an off-role.' },
      { kind: 'off', text: 'A is on jungle, an off-role.' },
    ]);
    // Moved to the other team on the same role, A is still back on top because they were first in line.
    expect(texts(teamNotes(teams([byHand(HOME, 'AF')], { priority: ['A'] }), 0, roster), 'owed')).toEqual(['A was off main last game, so was first in line: back on top.']);
  });

  it("doesn't call anyone first in line because of a swap the team maker never saw", () => {
    // Off main in game 1 only by hand: game 2 was made before that.
    expect(texts(teamNotes(teams([byHand(HOME, 'AB'), HOME]), 1, roster), 'owed')).toEqual([]);
    // Off main in game 1 as made, but put back by hand: they weren't off main after all.
    expect(texts(teamNotes(teams([byHand(game('B A C D E', 'F G H I J'), 'AB'), HOME]), 1, roster), 'owed')).toEqual([]);
  });
});

describe('rules a swap by hand breaks', () => {
  const POOLS = new Map([...roster].map(([name, p]) => [name, { ...p, topPool: 'AFK'.includes(name) ? 1 : 2 }]));
  const warned = (t: Teams, i = 0) => swapWarnings(t, i, POOLS);

  it('says nothing without swaps, or when they break nothing', () => {
    expect(warned(teams([game('B A C D E', 'F G H I J')], { priority: ['A'] }))).toEqual([]);
    expect(warned(teams([byHand(HOME, 'AF', 'CH')]))).toEqual([]);
    expect(warned(teams([byHand(HOME, 'AB', 'AB')], { priority: ['A', 'B'] }))).toEqual([]);
    expect(warned(teams([HOME]), 5)).toEqual([]);
  });

  it('sitting out twice, in these games or since the last one', () => {
    const k = { ...HOME, out: ['K'] };
    const a = { ...game('K B C D E', 'F G H I J'), out: ['A'] };
    expect(warned(teams([byHand(k, 'AK'), a]))).toEqual(['A also sits out game 2.']);
    expect(warned(teams([a, byHand(k, 'AK'), a]), 1)).toEqual(['A also sits out games 1 and 3.']);
    expect(warned(teams([byHand(k, 'AK')], { history: { satOut: {}, lastOut: ['A', 'F'] } }))).toEqual(['A also sat out their last game.']);
    // Whoever comes in, or was drawn to sit out anyway, isn't mentioned.
    expect(warned(teams([byHand({ ...HOME, out: ['K', 'L'] }, 'AK'), { ...HOME, out: ['K', 'L'] }]))).toEqual([]);
  });

  it('being off main two games running, before or after', () => {
    expect(warned(teams([byHand(HOME, 'BG', 'CD')], { priority: ['D'] }))).toEqual(['D was off main in their last game too.']);
    const dOnMid = game('A B D C E', 'F G H I J');
    expect(warned(teams([byHand(HOME, 'CD'), HOME, dOnMid]))).toEqual([]);
    expect(warned(teams([HOME, byHand(HOME, 'CD'), dOnMid]), 1)).toEqual(['D is off main in game 3 too.', 'C is off main in game 3 too.']);
    // They sit game 2 out, so game 3 is the next one they play.
    const dOut = { ...game('A B C K E', 'F G H I J'), out: ['D'] };
    expect(warned(teams([byHand({ ...HOME, out: ['K'] }, 'CD'), dOut, dOnMid]))).toEqual(['D is off main in game 3 too.']);
    // Already off main as made, or there because they asked: nothing new.
    expect(warned(teams([byHand(game('A B D C E', 'F G H I J'), 'DH')], { priority: ['D'] }))).toEqual([]);
    expect(warned(teams([byHand(HOME, 'CD')], { priority: ['C', 'D'], locks: { D: 'mid' } }))).toEqual(['C was off main in their last game too.']);
  });

  it('top laners from different pools', () => {
    expect(warned(teams([byHand({ ...HOME, out: ['L'] }, 'AL')]))).toEqual(['L and F are from different top-lane pools.']);
    // The same pool, or a clash that was there before the swap.
    expect(warned(teams([byHand({ ...HOME, out: ['K'] }, 'AK')]))).toEqual([]);
    expect(warned(teams([byHand(game('C B A D E', 'F G H I J'), 'BG')]))).toEqual([]);
  });

  it('a request that is not kept', () => {
    expect(warned(teams([byHand(HOME, 'CD')], { locks: { C: 'mid', E: 'sp' } }))).toEqual(['C asked for mid.']);
    // Same role on the other team, or sitting out: the request still stands.
    expect(warned(teams([byHand({ ...HOME, out: ['L'] }, 'CH', 'CL')], { locks: { C: 'mid' } }))).toEqual([]);
  });
});

describe('the sit-out outlook in words', () => {
  const pool = (n: number) => Array.from({ length: n }, (_, i) => `P${String(i + 1).padStart(2, '0')}`);
  const once = (n: number) => Object.fromEntries(pool(n).map((p) => [p, 1]));

  it('has nothing to say when everyone plays', () => {
    expect(sitOutSentences(sitOutOutlook(pool(10), {}))).toEqual([]);
  });

  it('names who is certain, one or more', () => {
    expect(sitOutSentences(sitOutOutlook(pool(11), { ...once(11), P04: 0 }))).toEqual(['P04 is certain to sit out game 1.']);
    expect(sitOutSentences(sitOutOutlook(pool(12), { ...once(12), P04: 0, P02: 0 }))).toEqual(['P02 and P04 are certain to sit out game 1.']);
  });

  it('says who a draw is between', () => {
    expect(sitOutSentences(sitOutOutlook(pool(11), { ...once(11), P04: 0, P02: 0 }))).toEqual([
      "Game 1's sit-out is drawn from P02 and P04, each with an equal chance.",
    ]);
    expect(sitOutSentences(sitOutOutlook(pool(12), { ...once(12), P04: 0, P02: 0, P07: 0 }))).toEqual([
      "Game 1's two sit-outs are drawn from P02, P04 and P07, each with an equal chance.",
    ]);
    expect(sitOutSentences(sitOutOutlook(pool(12), {}))).toEqual(["Game 1's two sit-outs are drawn from everyone who's in, each with an equal chance."]);
  });

  it('puts the certain first, then the places left', () => {
    const past = { ...Object.fromEntries(pool(13).map((p) => [p, 2])), P01: 0, P05: 1, P06: 1, P07: 1 };
    expect(sitOutSentences(sitOutOutlook(pool(13), past))).toEqual([
      'P01 is certain to sit out game 1.',
      'The other two places are drawn from P05, P06 and P07, each with an equal chance.',
    ]);
    expect(sitOutSentences(sitOutOutlook(pool(12), past))[1]).toBe('The other place is drawn from P05, P06 and P07, each with an equal chance.');
  });

  it("says who can't sit out", () => {
    const o = sitOutOutlook(pool(12), { ...once(12), P04: 0, P02: 0 }, { satOut: {}, lastOut: ['P09', 'P10'] });
    expect(sitOutSentences(o)).toEqual(['P02 and P04 are certain to sit out game 1.', "P09 and P10 can't sit out game 1: they sat out their last game."]);
  });
});
