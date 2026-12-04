/**
 * Requested roles for tonight: "Envy wants ADC". Sit-outs are still decided
 * first; then anyone with a request is put in that role in every game they
 * play, ahead of every other rule, and the teams are balanced around them.
 * Up to two players per role (one on each team).
 */
import { isRole, type Role } from './roles.ts';

export type RoleLocks = Record<string, Role>;

export const MAX_PER_ROLE = 2;

/** Requests that make sense: known players (only those in `only`, if given), real roles, at most two per role. */
export function cleanLocks(x: unknown, names: ReadonlySet<string>, only?: readonly string[]): RoleLocks {
  const out: RoleLocks = {};
  if (!x || typeof x !== 'object') return out;
  const count: Partial<Record<Role, number>> = {};
  for (const [name, role] of Object.entries(x as Record<string, unknown>)) {
    if (!names.has(name) || (only && !only.includes(name)) || !isRole(role)) continue;
    if ((count[role] ?? 0) >= MAX_PER_ROLE) continue;
    count[role] = (count[role] ?? 0) + 1;
    out[name] = role;
  }
  return out;
}

/** Roles that already have two requests (leaving out `except`'s own request). */
export function fullRoles(locks: RoleLocks, except?: string): Set<Role> {
  const count = new Map<Role, number>();
  for (const [name, role] of Object.entries(locks)) if (name !== except) count.set(role, (count.get(role) ?? 0) + 1);
  return new Set([...count].filter(([, c]) => c >= MAX_PER_ROLE).map(([r]) => r));
}
