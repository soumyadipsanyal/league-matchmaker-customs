import '../styles/extras.css';
import { useState } from 'react';
import { gameDate } from '../lib/history.ts';
import type { LedgerRow } from '../lib/ledger.ts';
import { ROLES, ROLE_NAME } from '../lib/roles.ts';
import { RoleIcon } from './Icons.tsx';
import { PlayerLink } from './PlayerLink.tsx';

type SortKey = 'name' | 'nights' | 'games' | 'satOut' | 'main' | 'secondary' | 'offRole' | 'where' | 'last' | 'next';

/** The headings, in order, and how the line above the table names each sort. `text` columns are left-aligned. */
const COLUMNS: { key: SortKey; head: string; label: string; text?: boolean }[] = [
  { key: 'nights', head: 'Nights', label: 'nights' },
  { key: 'games', head: 'Games', label: 'games' },
  { key: 'satOut', head: 'Sat out', label: 'games sat out' },
  { key: 'main', head: 'Main', label: 'games on a main role' },
  { key: 'secondary', head: 'Secondary', label: 'games on a secondary role' },
  { key: 'offRole', head: 'Off-role', label: 'off-role games' },
  { key: 'where', head: 'Where', label: 'games away from a main role', text: true },
  { key: 'last', head: 'Last game', label: 'last game', text: true },
  { key: 'next', head: 'Next', label: 'who is due something next', text: true },
];

/** The number a column sorts by. */
function sortValue(row: LedgerRow, key: Exclude<SortKey, 'name'>): number {
  if (key === 'where') return ROLES.reduce((sum, r) => sum + (row.offMainRoles[r] ?? 0), 0);
  // "2026-12-10" as 20261210, so later nights are higher.
  if (key === 'last') return row.last ? Number(row.last.date.replace(/-/g, '')) : 0;
  if (key === 'next') return (row.playsNext ? 2 : 0) + (row.owed ? 1 : 0);
  return row[key];
}

/** What the team maker works from: how often each player has played, sat out and been moved off their main role. */
export function Ledger({ rows }: { rows: LedgerRow[] }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false });
  const { key, desc } = sort;

  const list = [...rows].sort((a, b) => {
    // Nobody who hasn't played yet comes above someone who has, whichever way it's sorted.
    const unplayed = Number(a.games === 0) - Number(b.games === 0);
    if (unplayed) return unplayed;
    const byName = a.name.localeCompare(b.name);
    if (key === 'name') return desc ? -byName : byName;
    const d = sortValue(b, key) - sortValue(a, key);
    return (desc ? d : -d) || byName;
  });

  const click = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, desc: !s.desc } : { key: k, desc: k !== 'name' }));
  const ariaSort = (k: SortKey) => (key === k ? (desc ? 'descending' : 'ascending') : 'none');
  const label = COLUMNS.find((c) => c.key === key)?.label ?? 'name';
  const direction = key === 'name' ? (desc ? 'Z to A' : 'A to Z') : key === 'last' ? (desc ? 'latest first' : 'earliest first') : desc ? 'highest first' : 'lowest first';

  return (
    <section className="ex-ledger">
      <div className="sec-head">
        <h2>Sit-outs and off-roles</h2>
        <p className="sub">What the team maker works from: every saved game, plus nights typed in for Stats.</p>
      </div>
      <p className="sortline">
        Sorted by {label}, {direction}
      </p>
      <div className="scroll sscroll">
        <table className="rt st">
          <thead>
            <tr>
              <th scope="col" className="sticky" aria-sort={ariaSort('name')}>
                <button type="button" onClick={() => click('name')}>
                  Player
                </button>
              </th>
              {COLUMNS.map((c) => (
                <th scope="col" key={c.key} className={c.text ? 'xcol' : undefined} aria-sort={ariaSort(c.key)}>
                  <button type="button" onClick={() => click(c.key)}>
                    {c.head}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((row) => {
              const where = ROLES.flatMap((r) => (row.offMainRoles[r] ? [{ role: r, n: row.offMainRoles[r] }] : []));
              return (
                <tr key={row.name}>
                  <th scope="row" className="sticky">
                    <PlayerLink name={row.name} />
                  </th>
                  <td className="snum">{row.nights}</td>
                  <td className="snum">{row.games}</td>
                  <td className="snum">{row.satOut}</td>
                  <td className="snum">{row.main}</td>
                  <td className="snum">{row.secondary}</td>
                  <td className="snum">{row.offRole}</td>
                  <td className="xcol">
                    {where.length === 0 ? (
                      '–'
                    ) : (
                      <span className="ex-roles">
                        {where.map(({ role, n }) => (
                          <span key={role} className="ex-role" role="img" aria-label={`${ROLE_NAME[role]}, ${n} times`}>
                            <RoleIcon role={role} />×{n}
                          </span>
                        ))}
                      </span>
                    )}
                  </td>
                  <td className="xcol">
                    {!row.last ? (
                      '–'
                    ) : row.last.role === 'out' ? (
                      `Sat out, ${gameDate(row.last.date)}`
                    ) : (
                      <span className="ex-role" role="img" aria-label={`${ROLE_NAME[row.last.role]}, ${gameDate(row.last.date)}`}>
                        <RoleIcon role={row.last.role} />
                        {gameDate(row.last.date)}
                      </span>
                    )}
                  </td>
                  <td className="xcol">
                    {row.owed && <span className="ex-next">First in line for a main role</span>}
                    {row.playsNext && <span className="ex-next">Plays the next game</span>}
                    {!row.owed && !row.playsNext && '–'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note ex-under">
        Main, Secondary and Off-role count games by the roles on the roster today. 'First in line' means they were off their main role in the last
        game they played; 'plays the next game' means they sat out their last one. During a night, the team maker only counts that night's saved
        games while Use today's match record is on.
      </p>
    </section>
  );
}
