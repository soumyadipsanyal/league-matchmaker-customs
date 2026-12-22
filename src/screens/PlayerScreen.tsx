import '../styles/player.css';
import { useMemo, type ReactNode } from 'react';
import statsData from '../data/match-stats.json';
import sitOutData from '../data/sitout-history.json';
import { ChampIcon, RoleIcon } from '../components/Icons.tsx';
import { PlayerLink } from '../components/PlayerLink.tsx';
import { baseRating, roleSteps } from '../engine/rating.ts';
import { andList, fmt, plural } from '../lib/format.ts';
import { gameDate } from '../lib/history.ts';
import type { LedgerRow } from '../lib/ledger.ts';
import { minGamesForStars } from '../lib/medals.ts';
import { scoreText } from '../lib/performance.ts';
import {
  ordinal,
  playerProfile,
  profileNames,
  signed,
  type ChampionRow,
  type CompanyRow,
  type HeldRecord,
  type ProfileGame,
  type PlayerProfile,
  type RoleRow,
} from '../lib/profile.ts';
import { RECENT_NIGHTS, type RecordsFile, type SitOutHistory } from '../lib/records.ts';
import { ROLES, ROLE_NAME, roleWord, type Role } from '../lib/roles.ts';
import { oneTrickChamps, type Player, type PublicPlayer } from '../lib/roster.ts';
import { playerHref } from '../lib/routes.ts';
import { OBJECTIVE_COLS, PLAYER_COLS, RECORD_INFO, cellText, dec1, int, pct, thou, type Col } from '../lib/statformat.ts';
import { champKey, type PlayerRow, type StatLine, type StatsFile } from '../lib/stats.ts';

const STATS = statsData as StatsFile;
const SIT_OUTS = sitOutData as SitOutHistory;

interface Props {
  /** The player in the address ("#player/Darky"); may be a name nobody has. */
  name: string;
  players: PublicPlayer[];
  /** The unlocked roster, or null while the ratings are hidden. */
  rated: Map<string, Player> | null;
  drop: number;
  records: RecordsFile;
  /** Show the performance scores and rank: for the organiser only. */
  showScores: boolean;
}

/** Non-breaking spaces keep "Nov 26, 2026" together if the line wraps. */
const nightText = (date: string) => gameDate(date).replace(/ /g, '\u00a0');
const wonLost = (won: number, lost: number) => `${won}–${lost}`;
const scoreOr = (score: number | null | undefined) => (typeof score === 'number' ? scoreText(score) : '–');

function RoleTag({ role, children }: { role: Role; children?: ReactNode }) {
  return (
    <span className="pp-role">
      <RoleIcon role={role} title="" />
      <span>{ROLE_NAME[role]}</span>
      {children}
    </span>
  );
}

/** A column heading. `left` lines it up with a column of words rather than numbers. */
function Head({ children, title, left = false }: { children: ReactNode; title?: string; left?: boolean }) {
  return (
    <th scope="col" title={title} className={left ? 'pp-left' : undefined}>
      <span className="thl">{children}</span>
    </th>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="pp-sec" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** Ways back, and a picker to jump to someone else. */
function Nav({ name, names }: { name: string; names: string[] }) {
  const listed = names.includes(name);
  return (
    <div className="pp-nav">
      <a href="#stats">Stats</a>
      <a href="#roster">Roster</a>
      <label className="pick">
        <span>Player</span>
        <select
          value={listed ? name : ''}
          onChange={(e) => {
            window.location.hash = playerHref(e.target.value);
          }}
        >
          {!listed && (
            <option value="" disabled>
              Choose a player
            </option>
          )}
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** What the roster says: roles and one-tricks (with their ratings once unlocked). */
function RosterFacts({ player, full }: { player: PublicPlayer | null; full: Player | undefined }) {
  if (!player) return <p className="sub">Not on the roster.</p>;
  const secondary = player.secondary ?? [];
  const oneTricks = oneTrickChamps(player);
  return (
    <div className="pp-roles">
      {player.mains.length > 0 ? (
        <span className="pp-fact">
          <span className="pp-k">{player.mains.length === 1 ? 'Main role' : 'Main roles'}</span>
          {player.mains.map((r) => (
            <RoleTag key={r} role={r} />
          ))}
        </span>
      ) : (
        <span className="pp-fact">
          <span className="pp-k">Roles not set yet</span>
        </span>
      )}
      {secondary.length > 0 && (
        <span className="pp-fact">
          <span className="pp-k">Secondary</span>
          {secondary.map((r) => (
            <RoleTag key={r} role={r} />
          ))}
        </span>
      )}
      {oneTricks.length > 0 && (
        <span className="pp-fact">
          <span className="pp-k">{oneTricks.length === 1 ? 'One-trick' : 'One-tricks'}</span>
          {oneTricks.map((o) => {
            const rating = full?.otRating[o.key];
            return (
              <span className="otb" key={o.key} title={`One-tricks ${o.champ} (${andList(o.roles.map(roleWord))})`}>
                <ChampIcon champ={o.champ} champKey={o.key} />
                <span>{o.champ}</span>
                {rating !== undefined && <b>{fmt(rating)}</b>}
              </span>
            );
          })}
        </span>
      )}
    </div>
  );
}

function Tile({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <li className="rec">
      <span className="rlabel">{label}</span>
      <span className="rval">{value}</span>
      {children && <small>{children}</small>}
    </li>
  );
}

function Glance({ p, all, full, showScores }: { p: PlayerProfile; all: PlayerRow; full: Player | undefined; showScores: boolean }) {
  // All roles leaves support games out of KDA, so someone who has only supported would show a dash: use their support KDA, and say so.
  const support = p.roles.find((r) => r.role === 'sp');
  const kda = all.kda ?? support?.stats.kda ?? null;
  const kdaNote = !support ? null : all.kda === null ? 'as support' : 'support games not counted';
  return (
    <ul className="recgrid pp-tiles">
      <Tile label="Games" value={int(all.games)} />
      <Tile label="Won–lost" value={wonLost(all.wins, all.losses)}>
        {pct(all.winRate)} won
      </Tile>
      <Tile label="KDA" value={dec1(kda)}>
        {kdaNote}
      </Tile>
      <Tile label="Nights at" value={int(p.ledger?.nights ?? null)} />
      <Tile label="Sat out" value={int(p.ledger?.satOut ?? null)}>
        {p.ledger?.satOut === 1 ? 'game' : 'games'}
      </Tile>
      {showScores && (
        <Tile label="Score" value={scoreOr(p.score?.score)}>
          {p.rank ? `${ordinal(p.rank.place)} of ${p.rank.of} ranked` : `not ranked yet (needs ${plural(minGamesForStars('all'), 'game')})`}
        </Tile>
      )}
      {full && (
        <Tile label="Main rating" value={fmt(full.rating)}>
          {full.mains.length ? andList(full.mains.map((r) => ROLE_NAME[r])) : 'roles not set yet'}
        </Tile>
      )}
    </ul>
  );
}

/** The Stats by role and Champions columns: every stat the Stats tab has for players, plus games won and lost (the \u2060 keeps "W–L" on one line). */
const STAT_COLS: Col<PlayerRow>[] = PLAYER_COLS.flatMap((c) =>
  c.key === 'games' ? [c, { key: 'record', label: 'W–\u2060L', title: 'Games won and lost', value: (r: PlayerRow) => wonLost(r.wins, r.losses) }] : [c],
);
function StatHeads() {
  return STAT_COLS.map((c) => (
    <Head key={c.key} title={c.title}>
      {c.label}
    </Head>
  ));
}
function StatCells({ row }: { row: PlayerRow }) {
  return STAT_COLS.map((c) => (
    <td key={c.key} className="snum">
      {cellText(c, row)}
    </td>
  ));
}

/** Their rating in a role, and a word on where it comes from. */
function ratingIn(p: Player, role: Role, drop: number): { text: string; title: string } {
  const { steps, unlisted, rolesNotSet } = roleSteps(p, role);
  const why = rolesNotSet ? 'roles not set yet' : unlisted ? "not one of their roles, so it's the last-resort rating" : p.mains.includes(role) ? 'main role' : 'one of their roles';
  return { text: fmt(baseRating(p, role, steps, unlisted, drop)), title: `Rating as ${roleWord(role)}: ${why}` };
}

function ByRole({ p, all, full, unlocked, showScores, drop }: {
  p: PlayerProfile;
  all: PlayerRow;
  full: Player | undefined;
  unlocked: boolean;
  showScores: boolean;
  drop: number;
}) {
  const ratingCell = (r: RoleRow) => {
    const rating = full ? ratingIn(full, r.role, drop) : null;
    return (
      <td className="snum" title={rating?.title}>
        {rating?.text ?? '–'}
      </td>
    );
  };
  const jungle = p.roles.find((r) => r.role === 'jg')?.stats;
  return (
    <Section id="pp-roles-h" title="Stats by role">
      <p className="note">
        In All roles, support games only count towards Games, W–L, Win rate, VSPM, FB, Quadras and Pentas, and VSPM only counts support games.
      </p>
      <div className="scroll sscroll">
        <table className="rt st pp-dense">
          <thead>
            <tr>
              <th scope="col" className="sticky">
                <span className="thl">Role</span>
              </th>
              <StatHeads />
              {showScores && <Head title="Performance score, 0 to 100, pulled towards 50 while games are few. 50 is an average game in that role.">Score</Head>}
              {unlocked && <Head title="Their rating in that role">Rating</Head>}
            </tr>
          </thead>
          <tbody>
            <tr className="pp-all">
              <th scope="row" className="sticky">
                All roles
              </th>
              <StatCells row={all} />
              {showScores && <td className="snum">{scoreOr(p.score?.score)}</td>}
              {unlocked && (
                <td className="snum" title="Main rating">
                  {full ? fmt(full.rating) : '–'}
                </td>
              )}
            </tr>
            {p.roles.map((r) => (
              <tr key={r.role}>
                <th scope="row" className="sticky">
                  <RoleTag role={r.role}>{r.main && <span className="pp-tag">Main</span>}</RoleTag>
                </th>
                <StatCells row={r.stats} />
                {showScores && <td className="snum">{scoreOr(r.score?.score)}</td>}
                {unlocked && ratingCell(r)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {jungle && jungle.drakesPg !== null && (
        <p className="pp-obj">
          <span>Team objectives per jungle game:</span>
          {OBJECTIVE_COLS.map((c) => (
            <span key={c.key} title={c.title}>
              {c.label} <b>{cellText(c, jungle)}</b>
            </span>
          ))}
        </p>
      )}
    </Section>
  );
}

function Champ({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <span className="schamp">
      <ChampIcon champ={name} champKey={champKey(name)} />
      <span>{children ?? name}</span>
    </span>
  );
}

function Champions({ rows, showScores }: { rows: ChampionRow[]; showScores: boolean }) {
  return (
    <Section id="pp-champs-h" title="Champions">
      <div className="scroll sscroll">
        <table className="rt st pp-dense">
          <thead>
            <tr>
              <th scope="col" className="sticky">
                <span className="thl">Champion</span>
              </th>
              <Head>Played at</Head>
              <StatHeads />
              {showScores && <Head title="Plain average of the game scores on the champion. 50 is an average game in that role.">Avg score</Head>}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.champ}>
                <th scope="row" className="sticky">
                  <Champ name={c.champ} />
                </th>
                <td className="snum">
                  {c.roles.length ? (
                    <span className="champlist" role="img" aria-label={andList(c.roles.map((r) => ROLE_NAME[r]))}>
                      {c.roles.map((r) => (
                        <RoleIcon key={r} role={r} />
                      ))}
                    </span>
                  ) : (
                    '–'
                  )}
                </td>
                <StatCells row={c.stats} />
                {showScores && <td className="snum">{scoreOr(c.score)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** Stats the Games table shows its own way (the result, K/D/A, FB and the multi-kill), or that mean nothing for one game. */
const NOT_PER_GAME = new Set(['games', 'winRate', 'avgK', 'avgD', 'avgA', 'firstBloods', 'quadras', 'pentas']);
/** The Games table's stats: the ones in Stats by role, in the same order. */
const GAME_COLS = PLAYER_COLS.filter((c) => !NOT_PER_GAME.has(c.key));
/** What changes about a stat for a single game: how it's described, and the total it comes from, which goes above it. */
const IN_ONE_GAME: Record<string, { title: string; total?: { label: string; show: (l: StatLine) => string } }> = {
  kda: { title: 'Kills / deaths / assists, then (kills + assists) ÷ deaths', total: { label: 'K/D/A', show: (l) => `${l.k}/${l.d}/${l.a}` } },
  csm: { title: 'Creep score, then creep score per minute', total: { label: 'CS', show: (l) => int(l.cs) } },
  gpm: { title: 'Gold, then gold per minute', total: { label: 'Gold', show: (l) => thou(l.gold) } },
  dpm: { title: 'Damage to champions, then the same per minute', total: { label: 'Damage', show: (l) => thou(l.dmg ?? null) } },
  vspm: { title: 'Vision score, then vision score per minute', total: { label: 'Vision', show: (l) => int(l.vision ?? null) } },
  turretDmg: { title: 'Damage to turrets' },
};
/** By size: nothing below a double is worth a word. */
const MULTI_KILL = ['–', '–', 'Double', 'Triple', 'Quadra', 'Penta'];

/** What their team took in a jungle game: "2 drakes, 1 baron", breaking only after a comma. */
function objectivesText(stats: PlayerRow): string {
  if (stats.drakesPg === null) return '–';
  const took = OBJECTIVE_COLS.map((c) => ({ n: Number(c.value(stats)), one: c.label.slice(0, -1).toLowerCase() })).filter((x) => x.n > 0);
  return took.length ? took.map((x) => plural(x.n, x.one).replace(' ', '\u00a0')).join(', ') : 'None';
}

function GameRow({ l, showScores, jungles }: { l: ProfileGame; showScores: boolean; jungles: boolean }) {
  const { line, opponent, goldDiff, stats } = l;
  return (
    <tr>
      <th scope="row" className="sticky">
        {nightText(l.date)}
        <small>Game {l.game}</small>
      </th>
      <td className="snum">
        <b className={l.won ? 'pp-good' : 'pp-bad'}>{l.won ? 'Won' : 'Lost'}</b>
      </td>
      <td className="snum">
        {line.role ? (
          <span role="img" aria-label={ROLE_NAME[line.role]}>
            <RoleIcon role={line.role} />
          </span>
        ) : (
          '–'
        )}
      </td>
      <td className="pp-left">
        <Champ name={line.champ} />
      </td>
      {showScores && <td className="snum">{scoreOr(l.score)}</td>}
      {GAME_COLS.map((c) => {
        const total = IN_ONE_GAME[c.key]?.total;
        return (
          <td key={c.key} className="snum">
            {total ? (
              <>
                {total.show(line)}
                <small>{cellText(c, stats)}</small>
              </>
            ) : (
              cellText(c, stats)
            )}
          </td>
        );
      })}
      <td className="snum">{line.firstBlood ? 'Yes' : '–'}</td>
      <td className="snum">{MULTI_KILL[Math.min(line.multi ?? 0, 5)]}</td>
      <td className="pp-left pp-vs">
        {opponent ? (
          <Champ name={opponent.champ}>
            <PlayerLink name={opponent.player} />
            <small>{opponent.champ}</small>
          </Champ>
        ) : (
          '–'
        )}
      </td>
      <td className="snum">
        <span className={goldDiff === null || goldDiff === 0 ? undefined : goldDiff > 0 ? 'pp-good' : 'pp-bad'}>{signed(goldDiff)}</span>
      </td>
      {jungles && <td className="pp-left pp-took">{line.role === 'jg' ? objectivesText(stats) : '–'}</td>}
    </tr>
  );
}

function Games({ lines, showScores }: { lines: ProfileGame[]; showScores: boolean }) {
  const jungles = lines.some((l) => l.line.role === 'jg');
  return (
    <Section id="pp-games-h" title="Games">
      <div className="scroll sscroll">
        <table className="rt st pp-dense">
          <thead>
            <tr>
              <th scope="col" className="sticky">
                <span className="thl">Night</span>
              </th>
              <Head>Result</Head>
              <Head>Role</Head>
              <Head left>Champion</Head>
              {showScores && <Head title="Performance score for the game, 0 to 100. 50 is an average game in that role.">Score</Head>}
              {GAME_COLS.map((c) => {
                const own = IN_ONE_GAME[c.key];
                return (
                  <Head key={c.key} title={own?.title ?? c.title}>
                    {own?.total?.label ?? c.label}
                    {own?.total && <small>{c.label}</small>}
                  </Head>
                );
              })}
              <Head title="Got the first kill of the game">FB</Head>
              <Head title="Their biggest multi-kill of the game">Multi-kill</Head>
              <Head left title="The other team's player in the same role">
                Opponent
              </Head>
              <Head title="Their gold minus the opponent's, at the end of the game">Gold diff</Head>
              {jungles && (
                <Head left title="What their team took, in the games they jungled">
                  Objectives
                </Head>
              )}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <GameRow key={`${l.date}-${l.game}`} l={l} showScores={showScores} jungles={jungles} />
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Company({ id, title, rows, result }: { id: string; title: string; rows: CompanyRow[]; result: string }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className="scroll">
        <table className="rt st">
          <thead>
            <tr>
              <Head left>Player</Head>
              <Head>Games</Head>
              <Head title={result}>W–L</Head>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">
                  <PlayerLink name={r.name} />
                </th>
                <td className="snum">{r.games}</td>
                <td className="snum">{wonLost(r.won, r.lost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RecordsHeld({ held }: { held: HeldRecord[] }) {
  return (
    <Section id="pp-records-h" title="Records held">
      <ul className="recgrid">
        {held.map((r) => {
          const info = RECORD_INFO[r.key];
          return (
            <li key={r.key} className="rec">
              <span className="rlabel">{info.label}</span>
              {!r.flag && <span className="rval">{info.fmt(r.value)}</span>}
              <ul className="rholders">
                {r.games.map((h) => (
                  <li key={`${h.date}-${h.game}`}>
                    <ChampIcon champ={h.champ} champKey={champKey(h.champ)} />
                    <span>
                      <b>{h.champ}</b>
                      <small>
                        Game {h.game} · {nightText(h.date)}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
              {r.sharedWith.length > 0 && <p className="note">Shared with {andList(r.sharedWith)}</p>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function RoleCounts({ counts }: { counts: Partial<Record<Role, number>> }) {
  return ROLES.filter((r) => counts[r]).map((r) => (
    <RoleTag key={r} role={r}>
      ×{counts[r]}
    </RoleTag>
  ));
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SitOutsAndRoles({ row, hasMains, scoreboards }: { row: LedgerRow; hasMains: boolean; scoreboards: number }) {
  const some = (counts: Partial<Record<Role, number>>) => ROLES.some((r) => counts[r]);
  // The team maker only counts recent nights; worth a line of its own once older games make the two differ.
  const recentDiffers = ROLES.some((r) => (row.recentOffMain[r] ?? 0) !== (row.offMainRoles[r] ?? 0));
  return (
    <Section id="pp-ledger-h" title="Sit-outs and roles">
      <div className="card">
        {row.owed && <p>First in line for a main role next time.</p>}
        {row.playsNext && <p>Plays the next game.</p>}
        <dl className="pp-facts">
          <Fact label="Nights at">{row.nights}</Fact>
          <Fact label="Games played">{row.games}</Fact>
          <Fact label="Games sat out">{row.satOut}</Fact>
          {hasMains && (
            <>
              <Fact label="On a main role">{row.main}</Fact>
              <Fact label="On a secondary role">{row.secondary}</Fact>
              <Fact label="Off-role">{row.offRole}</Fact>
              {some(row.offMainRoles) && (
                <Fact label="Off main at">
                  <RoleCounts counts={row.offMainRoles} />
                </Fact>
              )}
              {recentDiffers && (
                <Fact label={`Off main, last ${RECENT_NIGHTS} nights`}>
                  {some(row.recentOffMain) ? <RoleCounts counts={row.recentOffMain} /> : 'None'}
                </Fact>
              )}
            </>
          )}
          {row.last && (
            <Fact label="Last game">
              {row.last.role === 'out' ? <span>Sat out</span> : <RoleTag role={row.last.role} />}
              <span>{nightText(row.last.date)}</span>
            </Fact>
          )}
        </dl>
        <p className="note">
          This is what the team maker works from. During a night it only counts that night's saved games while Use today's match record is on.
          {row.games > scoreboards && ' It includes saved games whose scoreboards aren’t typed in yet.'}
          {row.games < scoreboards && ' For a night with saved games only the saved ones count here, so this can be fewer than the scoreboards above.'}
        </p>
      </div>
    </Section>
  );
}

/** A player's own page: everything the site knows about them in one place. */
export function PlayerScreen({ name: asked, players, rated, drop, records, showScores }: Props) {
  const names = useMemo(() => profileNames(STATS, players), [players]);
  // The address may spell the name in any letter case ("#player/darky"): use the name as the roster has it.
  const name = useMemo(() => names.find((n) => n.toLowerCase() === asked.trim().toLowerCase()) ?? asked, [names, asked]);
  const p = useMemo(() => playerProfile(name, { stats: STATS, records, sitOuts: SIT_OUTS, players }), [name, records, players]);
  const unlocked = rated !== null;
  const full = rated?.get(name);

  if (!p.known) {
    return (
      <section className="band">
        <div className="wrap pp-page">
          <Nav name={name} names={names} />
          <div className="card">
            <h1>Nobody here by that name</h1>
            <p className="sub">Pick someone from the list, or find them on Stats or the Roster.</p>
          </div>
        </div>
      </section>
    );
  }

  const { all, ledger: row } = p;
  return (
    <section className="band">
      <div className="wrap pp-page">
        <Nav name={name} names={names} />
        <div className="pp-head">
          <h1>{name}</h1>
          <RosterFacts player={p.player} full={full} />
        </div>
        {all ? (
          <>
            <Glance p={p} all={all} full={full} showScores={showScores} />
            <ByRole p={p} all={all} full={full} unlocked={unlocked} showScores={showScores} drop={drop} />
            <Champions rows={p.champions} showScores={showScores} />
            <Games lines={p.lines} showScores={showScores} />
            <div className="pp-sec pp-two">
              <Company id="pp-with-h" title="Team-mates" rows={p.teammates} result="Won and lost together" />
              <Company id="pp-against-h" title="Opponents" rows={p.opponents} result={`${name}'s wins and losses against them`} />
            </div>
            {p.held.length > 0 && <RecordsHeld held={p.held} />}
          </>
        ) : (
          <p className="pp-sec">{row && row.games > 0 ? 'No scoreboards typed in for their games yet.' : 'No games recorded yet.'}</p>
        )}
        {row && row.nights > 0 && <SitOutsAndRoles row={row} hasMains={(p.player?.mains.length ?? 0) > 0} scoreboards={p.lines.length} />}
      </div>
    </section>
  );
}
