import '../styles/boxscore.css';
import type { ReactNode } from 'react';
import { scoreText, type ScoredLine } from '../lib/performance.ts';
import { ROLES, ROLE_NAME } from '../lib/roles.ts';
import { int, thou } from '../lib/statformat.ts';
import { champKey, type StatGame, type StatLine, type TeamObjectives } from '../lib/stats.ts';
import { ChampIcon, RoleIcon } from './Icons.tsx';
import { PlayerLink } from './PlayerLink.tsx';

type Side = 'blue' | 'red';
const SIDE_NAME: Record<Side, string> = { blue: 'Blue side', red: 'Red side' };

/** A number from the stats file, or null (shown as a dash) when it wasn't recorded. */
const known = (v: number | null | undefined): number | null => (typeof v === 'number' ? v : null);

/** A team's total, or null when anyone's number is missing: a part total would look like the real one. */
function teamTotal(team: readonly StatLine[], value: (l: StatLine) => number | null | undefined): number | null {
  let total = 0;
  for (const l of team) {
    const v = known(value(l));
    if (v === null) return null;
    total += v;
  }
  return total;
}

/** Top to support. Without roles the file's own order is already that. */
const inRoleOrder = (lines: readonly ScoredLine[]): ScoredLine[] => {
  const place = (l: ScoredLine) => (l.line.role ? ROLES.indexOf(l.line.role) : l.team.indexOf(l.line));
  return [...lines].sort((a, b) => place(a) - place(b));
};

/** One side of a game: the result and team totals, then a row per player. */
function SideBox({ side, game, lines, showScores }: { side: Side; game: StatGame; lines: readonly ScoredLine[]; showScores: boolean }) {
  const team = game[side];
  const won = game.winner === side;
  return (
    <div className={`bx-side ${side}${won ? ' won' : ''}`}>
      <div className="bx-head">
        <h4 className={side}>{SIDE_NAME[side]}</h4>
        <span className={won ? `res ${side}` : 'bx-lost'}>{won ? 'Won' : 'Lost'}</span>
        <span className="bx-totals">
          <span title="Kills / deaths / assists">
            <b>
              {int(teamTotal(team, (l) => l.k))}/{int(teamTotal(team, (l) => l.d))}/{int(teamTotal(team, (l) => l.a))}
            </b>{' '}
            K/D/A
          </span>
          <span>
            <b>{thou(teamTotal(team, (l) => l.gold))}</b> gold
          </span>
          <span title="Damage to champions">
            <b>{thou(teamTotal(team, (l) => l.dmg))}</b> damage
          </span>
        </span>
      </div>
      <div className="scroll sscroll">
        <table className="rt st bx-table" aria-label={`Game ${game.game}, ${SIDE_NAME[side]}`}>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr">Role</span>
              </th>
              <th scope="col" className="sticky bx-l">
                Player
              </th>
              <th scope="col" className="bx-l">
                Champion
              </th>
              <th scope="col" title="Kills / deaths / assists">
                K/D/A
              </th>
              <th scope="col" title="Minions and monsters killed">
                CS
              </th>
              <th scope="col">Gold</th>
              <th scope="col" title="Damage to champions">
                Damage
              </th>
              <th scope="col" title="Vision score">
                Vision
              </th>
              {showScores && <th scope="col">Score</th>}
            </tr>
          </thead>
          <tbody>
            {inRoleOrder(lines.filter((l) => l.side === side)).map(({ line, score }) => (
              <tr key={line.player}>
                <td className="bx-role">
                  {line.role && (
                    <>
                      <RoleIcon role={line.role} />
                      <span className="sr">{ROLE_NAME[line.role]}</span>
                    </>
                  )}
                </td>
                <th scope="row" className="sticky">
                  <span className="bx-player">
                    <PlayerLink name={line.player} />
                    {line.firstBlood && <span className="bx-fb">First blood</span>}
                  </span>
                </th>
                <td className="bx-l bx-champ">
                  <span className="schamp">
                    <ChampIcon champ={line.champ} champKey={champKey(line.champ)} />
                    <span>{line.champ}</span>
                  </span>
                </td>
                <td className="snum">
                  {int(known(line.k))}/{int(known(line.d))}/{int(known(line.a))}
                </td>
                <td className="snum">{int(known(line.cs))}</td>
                <td className="snum">{thou(known(line.gold))}</td>
                <td className="snum">{thou(known(line.dmg))}</td>
                <td className="snum">{int(known(line.vision))}</td>
                {showScores && <td className="snum bx-score">{score === null ? '–' : scoreText(score)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const OBJECTIVES = [
  ['towers', 'Towers'],
  ['inhibitors', 'Inhibitors'],
  ['dragons', 'Dragons'],
  ['barons', 'Barons'],
  ['heralds', 'Heralds'],
  ['grubs', 'Void grubs'],
] as const satisfies readonly (readonly [keyof TeamObjectives, string])[];

/** "8–9": blue's number, then red's, in their colours. */
function Pair({ blue, red }: { blue: number; red: number }) {
  return (
    <>
      <b className="blue">{blue}</b>–<b className="red">{red}</b>
    </>
  );
}

/** Both sides' objectives on one line, blue first. */
function Objectives({ blue, red }: { blue: TeamObjectives; red: TeamObjectives }) {
  return (
    <p className="bx-obj">
      <span className="sr">Objectives, Blue side first: </span>
      {OBJECTIVES.map(([key, label], i): ReactNode => (
        <span key={key}>
          {i > 0 && ' · '}
          <span className="bx-o">
            {label} <Pair blue={blue[key]} red={red[key]} />
            {key === 'dragons' && (blue.elders > 0 || red.elders > 0) && (
              <>
                {' '}
                (Elder <Pair blue={blue.elders} red={red.elders} />)
              </>
            )}
          </span>
        </span>
      ))}
    </p>
  );
}

/**
 * One game's full scoreboard, on the sides it was played. `lines` are that
 * game's lines from scoreLines(). The performance scores only show with
 * `showScores` (while the ratings are unlocked).
 */
export function BoxScore({ game, lines, showScores }: { game: StatGame; lines: readonly ScoredLine[]; showScores: boolean }) {
  return (
    <div className="bx">
      <div className="bx-sides">
        <SideBox side="blue" game={game} lines={lines} showScores={showScores} />
        <SideBox side="red" game={game} lines={lines} showScores={showScores} />
      </div>
      {game.objectives && <Objectives blue={game.objectives.blue} red={game.objectives.red} />}
    </div>
  );
}

/** What the scores mean. Once per night, under its games, and only while the scores show. */
export function BoxScoreKey() {
  return <p className="note">Score: how the game compares with every other recorded game in the same role; 50 is average. It shifts a little as games are added.</p>;
}
