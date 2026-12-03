import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Balancer } from '../src/engine/balance.ts';
import { createMatchmaker } from '../src/engine/matchmaker.ts';
import { rolePenalty, scoreLineup } from '../src/engine/score.ts';
import { ROLES } from '../src/lib/roles.ts';
import { validateRoster, type LockedRosterFile } from '../src/lib/roster.ts';
import { syntheticRoster, toMatch } from './helpers.ts';

// Made-up players throughout, except the check on the shipped roster file.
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

describe('top-lane pools', () => {
  it.each([3, 8, 21])('still finds exactly the best lineup among those whose top laners share a pool (roster %i)', (seed) => {
    const players = toMatch(syntheticRoster(10, seed));
    const pools = [1, 2, 1, 2, 1, 2, 2, 1, 0, 2];
    const ok = (a: number, b: number) => pools[a] === 0 || pools[b] === 0 || pools[a] === pools[b];
    let brute = Infinity;
    for (let mask = 0; mask < 1024; mask++) {
      if (!(mask & 1) || [...Array(10).keys()].filter((i) => mask & (1 << i)).length !== 5) continue;
      const A = [...Array(10).keys()].filter((i) => mask & (1 << i));
      const B = [...Array(10).keys()].filter((i) => !(mask & (1 << i)));
      for (const pa of perms)
        for (const pb of perms) {
          if (!ok(A[pa.indexOf(0)], B[pb.indexOf(0)])) continue;
          const blue = ROLES.map((_, r) => players[A[pa.indexOf(r)]].slots[r]);
          const red = ROLES.map((_, r) => players[B[pb.indexOf(r)]].slots[r]);
          brute = Math.min(brute, scoreLineup(blue, red).score);
        }
    }
    const m = {
      n: 10,
      value: new Float64Array(players.flatMap((p) => p.slots.map((x) => x.value))),
      penalty: new Float64Array(players.flatMap((p) => p.slots.map((x) => rolePenalty(x)))),
      topPool: Uint8Array.from(pools),
    };
    const [best] = new Balancer(m).search([...Array(10).keys()]);
    expect(best.score).toBeCloseTo(brute, 9);
    expect(ok(best.blue[0], best.red[0])).toBe(true);
  });

  it('never puts top laners from different pools against each other, game after game', () => {
    const roster = toMatch(syntheticRoster(13, 4)).map((p, i) => ({ ...p, topPool: (i % 2) + 1 }));
    const pool = new Map(roster.map((p) => [p.name, p.topPool]));
    const res = createMatchmaker()({ players: roster, games: 3, mode: 'make', sitOrder: roster.map((p) => p.name) });
    for (const g of res.games) expect(pool.get(g.blue[0].name)).toBe(pool.get(g.red[0].name));
  });

  it('checks the roster file: pools are 1 or 2, and every shipped player has one', () => {
    expect(validateRoster([{ name: 'A', rating: 5, roles: { top: 0 }, topPool: 3 }]).join('\n')).toMatch(/"topPool" must be 1 or 2/);
    expect(validateRoster([{ name: 'A', rating: 5, roles: { top: 0 }, topPool: 1 }])).toEqual([]);
    const locked = JSON.parse(fs.readFileSync(new URL('../src/data/roster.locked.json', import.meta.url), 'utf8')) as LockedRosterFile;
    expect(locked.players.filter((p) => p.topPool !== 1 && p.topPool !== 2).map((p) => p.name)).toEqual([]);
  });
});
