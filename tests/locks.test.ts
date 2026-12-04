import { describe, expect, it } from 'vitest';
import { Balancer } from '../src/engine/balance.ts';
import { createMatchmaker } from '../src/engine/matchmaker.ts';
import { rolePenalty, scoreLineup } from '../src/engine/score.ts';
import { cleanLocks, fullRoles } from '../src/lib/locks.ts';
import { ROLES } from '../src/lib/roles.ts';
import { syntheticRoster, toMatch } from './helpers.ts';

// Made-up players throughout.
const perms: number[][] = [];
const permute = (a: number[], l: number) => {
  if (l === a.length) return void perms.push([...a]);
  for (let i = l; i < a.length; i++) {
    [a[l], a[i]] = [a[i], a[l]];
    permute(a, l + 1);
    [a[l], a[i]] = [a[i], a[l]];
  }
};
permute([0, 1, 2, 3, 4], 0);

const matrix = (players: ReturnType<typeof toMatch>, lock: number[], pools?: number[]) => ({
  n: 10,
  value: new Float64Array(players.flatMap((p) => p.slots.map((x) => x.value))),
  penalty: new Float64Array(players.flatMap((p) => p.slots.map((x) => rolePenalty(x)))),
  lock: Int8Array.from(lock),
  ...(pools ? { topPool: Uint8Array.from(pools) } : {}),
});
const roleOf = (l: { blue: number[]; red: number[] }, p: number) => (l.blue.includes(p) ? l.blue.indexOf(p) : l.red.indexOf(p));

describe('requested roles', () => {
  it.each([2, 9])('still finds exactly the best lineup among those that honour the request (roster %i)', (seed) => {
    const players = toMatch(syntheticRoster(10, seed));
    const lock = [-1, -1, 3, -1, -1, -1, -1, -1, -1, -1]; // player 2 must play ADC
    let brute = Infinity;
    for (let mask = 0; mask < 1024; mask++) {
      if (!(mask & 1) || [...Array(10).keys()].filter((i) => mask & (1 << i)).length !== 5) continue;
      const A = [...Array(10).keys()].filter((i) => mask & (1 << i));
      const B = [...Array(10).keys()].filter((i) => !(mask & (1 << i)));
      for (const pa of perms)
        for (const pb of perms) {
          const where = A.includes(2) ? pa[A.indexOf(2)] : pb[B.indexOf(2)];
          if (where !== 3) continue;
          const blue = ROLES.map((_, r) => players[A[pa.indexOf(r)]].slots[r]);
          const red = ROLES.map((_, r) => players[B[pb.indexOf(r)]].slots[r]);
          brute = Math.min(brute, scoreLineup(blue, red).score);
        }
    }
    const [best] = new Balancer(matrix(players, lock)).search([...Array(10).keys()]);
    expect(best.score).toBeCloseTo(brute, 9);
    expect(roleOf(best, 2)).toBe(3);
  });

  it('puts two requests for the same role on opposite teams', () => {
    const players = toMatch(syntheticRoster(10, 5));
    const [best] = new Balancer(matrix(players, [-1, 1, -1, -1, 1, -1, -1, -1, -1, -1])).search([...Array(10).keys()]);
    expect(best.blue[1] === 1 || best.red[1] === 1).toBe(true);
    expect(best.blue[1] === 4 || best.red[1] === 4).toBe(true);
  });

  it('lets the top-lane pools give way only when a request makes them impossible', () => {
    const players = toMatch(syntheticRoster(10, 6));
    // Player 0 (pool 2) asks for top, everyone else is pool 1: no same-pool top lane exists.
    const lonely = new Balancer(matrix(players, [0, -1, -1, -1, -1, -1, -1, -1, -1, -1], [2, 1, 1, 1, 1, 1, 1, 1, 1, 1])).search([...Array(10).keys()]);
    expect(lonely).toHaveLength(1);
    expect(roleOf(lonely[0], 0)).toBe(0);
    // With a pool 2 partner available, the pools still hold.
    const pools = [2, 2, 1, 1, 1, 1, 1, 1, 1, 1];
    const [l] = new Balancer(matrix(players, [0, -1, -1, -1, -1, -1, -1, -1, -1, -1], pools)).search([...Array(10).keys()]);
    expect(pools[l.blue[0]]).toBe(pools[l.red[0]]);
  });

  it('holds in every game the player is in, keeps the drawn sit-outs, and survives Shuffle', () => {
    const roster = toMatch(syntheticRoster(12, 7));
    const names = roster.map((p) => p.name);
    const who = names[5];
    const sitOrder = [...names];
    const run = createMatchmaker();
    const made = run({ players: roster, games: 3, mode: 'make', sitOrder, locks: { [who]: 'adc' } });
    // Sit-outs come straight from the draw, as without requests.
    const plain = createMatchmaker()({ players: roster, games: 3, mode: 'make', sitOrder });
    expect(made.games.map((g) => g.out)).toEqual(plain.games.map((g) => g.out));
    for (const g of made.games) {
      if (g.out.includes(who)) continue;
      expect([g.blue[3].name, g.red[3].name]).toContain(who);
    }
    const shuffled = run({ players: roster, games: 3, mode: 'shuffle', seed: 3, sitOrder, locks: { [who]: 'adc' }, avoid: [] });
    for (const g of shuffled.games) if (!g.out.includes(who)) expect([g.blue[3].name, g.red[3].name]).toContain(who);
  });

  it('keeps at most two requests per role, for known players only', () => {
    const names = new Set(['A', 'B', 'C', 'D']);
    expect(cleanLocks({ A: 'adc', B: 'adc', C: 'adc', D: 'mid', Zed: 'top', E: 'bot' }, names)).toEqual({ A: 'adc', B: 'adc', D: 'mid' });
    expect(cleanLocks({ A: 'adc', B: 'mid' }, names, ['B'])).toEqual({ B: 'mid' });
    expect([...fullRoles({ A: 'adc', B: 'adc', C: 'mid' })]).toEqual(['adc']);
    expect([...fullRoles({ A: 'adc', B: 'adc' }, 'A')]).toEqual([]);
  });
});
