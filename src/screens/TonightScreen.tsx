import '../styles/organiser.css';
import { useState } from 'react';
import { ADJUST_MAX, ADJUST_STEP, type Adjustments } from '../lib/adjust.ts';
import { andList, fmt, plural } from '../lib/format.ts';
import { sitOutOutlook } from '../lib/ledger.ts';
import { fullRoles, type RoleLocks } from '../lib/locks.ts';
import { ROLES, ROLE_NAME, roleWord, type Role } from '../lib/roles.ts';
import { oneTrickChamps, otId, type Player, type PublicPlayer } from '../lib/roster.ts';
import { sitOutSentences } from '../lib/teamnotes.ts';
import { ChampIcon, RoleIcon } from '../components/Icons.tsx';

interface Props {
  players: PublicPlayer[];
  /** Unlocked roster, by name. */
  rated: Map<string, Player> | null;
  selected: ReadonlySet<string>;
  ots: ReadonlySet<string>;
  games: number;
  busy: boolean;
  error: string;
  onTogglePlayer: (name: string) => void;
  onToggleOt: (id: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  onGames: (g: number) => void;
  /** Tonight's adjustments: percentage lower, by player. */
  adjust: Adjustments;
  /** Off their main role last game (this visit, or today's record): first in line for it. */
  owed: string[];
  /** "Use today's match record" is pressed in. */
  useRecord: boolean;
  onUseRecord: () => void;
  /** Today's saved games, summarised. */
  today: { label: string; games: number; lastOut: string[]; owed: string[]; note: string };
  /** Unlocked with the master password. */
  organiser: boolean;
  /** Tonight's "All matches done" state, for the organiser's button. */
  finish: { done: boolean; canFinish: boolean; status: { state: 'saving' | 'saved' | 'error'; message: string } | null };
  onFinish: () => void;
  /** Set once the organiser has said a night's games are over (for the last day or so). */
  finished: { label: string; statsUp: boolean } | null;
  onAdjust: (name: string, pct: number) => void;
  onResetAdjust: () => void;
  /** Tonight's requested roles, by player. */
  locks: RoleLocks;
  onLock: (name: string, role: Role) => void;
  onUnlockRole: (name: string) => void;
  onClearLocks: () => void;
  /** What the next Make teams will draw the sit-outs from. */
  sitOut: { past: Record<string, number>; tonight?: { satOut: Record<string, number>; lastOut: string[] } };
  /** Who was at the most recent night on record, for picking the same players again; null if there is none. */
  lastNight: { label: string; names: string[] } | null;
  /** Replaces the selection with these players. */
  onPick: (names: string[]) => void;
  onMake: () => void;
}

export function TonightScreen(props: Props) {
  const { players, rated, selected, ots, games, busy, adjust, sitOut, lastNight } = props;
  const [adjOpen, setAdjOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [outOpen, setOutOpen] = useState(false);
  const [lockName, setLockName] = useState('');
  const [lockRole, setLockRole] = useState<Role | ''>('');
  const locks = props.locks;
  const inTonight = players.filter((p) => selected.has(p.name));
  const adjusted = inTonight.filter((p) => (adjust[p.name] ?? 0) > 0);
  const firstInLine = inTonight.filter((p) => props.owed.includes(p.name)).map((p) => p.name);
  // Requests for players who are in tonight (anyone deselected keeps theirs, but it isn't used).
  const requested = inTonight.filter((p) => locks[p.name]).map((p) => [p.name, locks[p.name]] as const);
  const canRequest = inTonight.filter((p) => !locks[p.name]);
  const full = fullRoles(Object.fromEntries(requested));
  const addLock = () => {
    if (!lockName || !lockRole) return;
    props.onLock(lockName, lockRole);
    setLockName('');
    setLockRole('');
  };
  const count = players.filter((p) => selected.has(p.name)).length;
  const short = Math.max(0, 10 - count);
  const allowedCount = players.reduce((n, p) => n + (selected.has(p.name) ? oneTrickChamps(p).filter((o) => ots.has(otId(p.name, o.key))).length : 0), 0);

  // Who is in line to sit out the next game made. Whoever sat out their last game goes to the end of the list.
  const outlook = sitOutOutlook(
    inTonight.map((p) => p.name),
    sitOut.past,
    sitOut.tonight,
  );
  const line = [...outlook.order.filter((e) => !e.safe), ...outlook.order.filter((e) => e.safe)];
  const outTonight = line.some((e) => e.tonight > 0);
  const lastNightIn = lastNight !== null && lastNight.names.length === selected.size && lastNight.names.every((n) => selected.has(n));

  let msg = '';
  if (short > 0) msg = `Pick ${plural(short, 'more player')} to make teams.`;
  else if (count > 10) msg = `${plural(count - 10, 'player')} sit${count - 10 === 1 ? 's' : ''} out each game, drawn first: fewest past sit-outs, then at random.`;
  else msg = 'Exactly ten: everyone plays every game.';

  return (
    <>
      <section className="band">
        <div className="wrap">
          <div className="sec-head">
            <h1>Who's playing tonight</h1>
            <p className="sub">Tap everyone who's in. To allow a one-trick tonight, tap the champion next to that player.</p>
          </div>
          <div className="toolbar">
            <p className="count" aria-live="polite">
              <b>{count}</b> of {players.length} selected
              {allowedCount > 0 && <span className="pill">{plural(allowedCount, 'one-trick')} allowed</span>}
            </p>
            <div className="act">
              <button type="button" className="btn ghost sm" onClick={props.onSelectAll} disabled={count === players.length}>
                Select all
              </button>
              <button type="button" className="btn ghost sm" onClick={props.onClear} disabled={count === 0}>
                Clear
              </button>
              {lastNight && (
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => props.onPick(lastNight.names)}
                  disabled={lastNightIn}
                  title={`Select the ${lastNight.names.length} who were at ${lastNight.label}`}
                >
                  Last night's players
                </button>
              )}
            </div>
          </div>
          <p className="rolesnote">
            <svg className="gl" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v6M12 7.5v.5" />
            </svg>
            Only main roles are shown, but all players are considered for secondary roles as well. Main roles are preferred, nobody is
            off-role two games running, and nobody keeps getting the same off-role (a secondary role can repeat).
          </p>
          <div className="recordbar">
            <button type="button" className="btn ghost sm recbtn" aria-pressed={props.useRecord} onClick={props.onUseRecord}>
              <span className="tick" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="gl">
                  <path d="M5 12.5 10 17.5 19 7" />
                </svg>
              </span>
              Use today's match record
            </button>
            {props.organiser && (
              <button
                type="button"
                className="btn ghost sm recbtn donebtn"
                aria-pressed={props.finish.done}
                disabled={!props.finish.canFinish || props.finish.status?.state === 'saving'}
                onClick={props.onFinish}
                title={
                  !props.finish.canFinish
                    ? "Save tonight's games from the Teams tab first."
                    : props.finish.done
                      ? 'Tonight is marked done. Press to reopen it.'
                      : "No more games tonight: they'll be up in Match history and Stats soon."
                }
              >
                <span className="tick" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="gl">
                    <path d="M5 12.5 10 17.5 19 7" />
                  </svg>
                </span>
                All matches done
              </button>
            )}
            {props.useRecord && (
              <p className="note recinfo" aria-live="polite">
                {props.today.games === 0
                  ? `Nothing saved yet for ${props.today.label}. The organiser saves games from the Teams tab.`
                  : `${props.today.label}: ${plural(props.today.games, 'game')} saved.` +
                    (props.today.lastOut.length ? ` ${andList(props.today.lastOut)} sat out their last game, so they play next.` : '')}
                {props.today.note && ` ${props.today.note}`}
              </p>
            )}
          </div>
          {props.organiser && props.finish.status && (
            <p className={`savenote ${props.finish.status.state}`} role="status">
              {props.finish.status.message}
            </p>
          )}
          {props.finished && (
            <p className="rolesnote donenote">
              <svg className="gl" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 21V4M5 4h12l-2.5 4L17 12H5" />
              </svg>
              All matches done for {props.finished.label}.{' '}
              {props.finished.statsUp ? 'The games are up in Match history and Stats.' : 'The games will be up in Match history and Stats soon.'}
            </p>
          )}
          {firstInLine.length > 0 && (
            <p className="rolesnote owed">
              <svg className="gl" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 4v10M7 9l5-5 5 5M5 20h14" />
              </svg>
              {andList(firstInLine)} {firstInLine.length === 1 ? 'was' : 'were'} off their main role last game, so they're first in line for it
              next time you make teams.
            </p>
          )}
          <ul className="pgrid">
            {players.map((p) => {
              const on = selected.has(p.name);
              const r = rated?.get(p.name);
              const notSet = p.roles.length === 0;
              return (
                <li className="prow" key={p.name}>
                  <button
                    type="button"
                    className="ptog"
                    aria-pressed={on}
                    onClick={() => props.onTogglePlayer(p.name)}
                    title={
                      notSet
                        ? `${p.name}: roles not set`
                        : `${p.name}: main ${p.mains.map((m) => ROLE_NAME[m].toLowerCase()).join(' and ')}` +
                          (p.secondary?.length ? `, secondary ${p.secondary.map((m) => ROLE_NAME[m].toLowerCase()).join(' and ')}` : '') +
                          (p.topPool ? `, top-lane pool ${p.topPool}` : '')
                    }
                  >
                    <span className="tick" aria-hidden="true">
                      <svg viewBox="0 0 24 24" className="gl">
                        <path d="M5 12.5 10 17.5 19 7" />
                      </svg>
                    </span>
                    <span className="pinfo">
                      <span className="pname">{p.name}</span>
                      <span className="pmeta">
                        {notSet ? (
                          <span className="tag">Roles not set</span>
                        ) : (
                          <>
                            {p.mains.map((m) => (
                              <RoleIcon key={m} role={m} title={`Main: ${ROLE_NAME[m]}`} />
                            ))}
                            <span>{p.mains.map((m) => ROLE_NAME[m]).join(' / ')}</span>
                          </>
                        )}
                      </span>
                    </span>
                    {on && (adjust[p.name] ?? 0) > 0 && (
                      <span className="adjtag" title={`${adjust[p.name]}% lower tonight`}>
                        −{adjust[p.name]}%
                      </span>
                    )}
                    {on && locks[p.name] && (
                      <span className="adjtag locktag" title={`Plays ${roleWord(locks[p.name])} tonight (requested)`}>
                        {ROLE_NAME[locks[p.name]]}
                      </span>
                    )}
                    {r && <span className="prate">{fmt(r.rating)}</span>}
                  </button>
                  {oneTrickChamps(p).map((o) => {
                    const id = otId(p.name, o.key);
                    return (
                      <button
                        key={id}
                        type="button"
                        className="otog"
                        aria-pressed={ots.has(id)}
                        disabled={!on}
                        onClick={() => props.onToggleOt(id)}
                        title={on ? `Allow ${p.name} on ${o.champ} (${andList(o.roles.map(roleWord))}) tonight` : `Select ${p.name} first`}
                      >
                        <ChampIcon champ={o.champ} champKey={o.key} />
                        <span className="otl">
                          <span>{o.champ}</span>
                          {r && r.otRating[o.key] !== undefined && <small>{fmt(r.otRating[o.key])}</small>}
                        </span>
                      </button>
                    );
                  })}
                </li>
              );
            })}
          </ul>
          <details className="night adjust" open={adjOpen} onToggle={(e) => setAdjOpen(e.currentTarget.open)}>
            <summary>
              <span className="nt">Adjust for tonight</span>
              <span className="nmeta">{adjusted.length ? `${plural(adjusted.length, 'player')} lowered` : 'Nobody adjusted'}</span>
              <svg className="gl chev" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            {adjOpen && (
              <div className="nbody">
                <p className="note">
                  Someone off their game tonight? Lower their overall skill for tonight's teams only: every role and one-trick drops by that much. Saved
                  ratings don't change. Takes effect when you press Make teams.
                </p>
                {inTonight.length === 0 ? (
                  <p className="note">Select who's playing first.</p>
                ) : (
                  <ul className="adjlist">
                    {inTonight.map((p) => {
                      const pct = adjust[p.name] ?? 0;
                      const r = rated?.get(p.name);
                      return (
                        <li key={p.name} className={pct > 0 ? 'on' : undefined}>
                          <label htmlFor={`adj-${p.name}`} className="adjname">
                            {p.name}
                          </label>
                          <input
                            id={`adj-${p.name}`}
                            type="range"
                            min={0}
                            max={ADJUST_MAX}
                            step={ADJUST_STEP}
                            value={pct}
                            onChange={(e) => props.onAdjust(p.name, Number(e.target.value))}
                            aria-valuetext={pct ? `${pct}% lower tonight` : 'Normal'}
                          />
                          <output htmlFor={`adj-${p.name}`} className="adjval">
                            {pct ? `−${pct}%` : 'Normal'}
                          </output>
                          {r && pct > 0 && (
                            <small className="adjnum">
                              {fmt(r.rating)} → {fmt(r.rating * (1 - pct / 100))}
                            </small>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {adjusted.length > 0 && (
                  <button type="button" className="btn ghost sm" onClick={props.onResetAdjust}>
                    Reset everyone to normal
                  </button>
                )}
              </div>
            )}
          </details>
          <details className="night adjust" open={lockOpen} onToggle={(e) => setLockOpen(e.currentTarget.open)}>
            <summary>
              <span className="nt">Request a role</span>
              <span className="nmeta">{requested.length ? plural(requested.length, 'request') : 'No requests'}</span>
              <svg className="gl chev" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            {lockOpen && (
              <div className="nbody">
                <p className="note">
                  Someone wants a particular role? Pick them and the role. Who sits out is still drawn first; then they play that role in every
                  game they're in, ahead of every other rule, and the teams are balanced around them. Up to two players per role, one on each team.
                </p>
                {inTonight.length === 0 ? (
                  <p className="note">Select who's playing first.</p>
                ) : (
                  <div className="lockrow">
                    <label className="pick">
                      <span>Player</span>
                      <select value={lockName} onChange={(e) => setLockName(e.target.value)}>
                        <option value="">Choose…</option>
                        {canRequest.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="pick">
                      <span>Role</span>
                      <select value={lockRole} onChange={(e) => setLockRole(e.target.value as Role | '')}>
                        <option value="">Choose…</option>
                        {ROLES.map((r) => (
                          <option key={r} value={r} disabled={full.has(r)}>
                            {ROLE_NAME[r]}
                            {full.has(r) ? ' (two already)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="btn sm" disabled={!lockName || !lockRole || full.has(lockRole as Role)} onClick={addLock}>
                      Add
                    </button>
                  </div>
                )}
                {requested.length > 0 && (
                  <ul className="locklist">
                    {requested.map(([name, role]) => (
                      <li key={name}>
                        <RoleIcon role={role} title="" />
                        <span>
                          <b>{name}</b> plays {roleWord(role)}
                        </span>
                        <button type="button" className="btn ghost sm" onClick={() => props.onUnlockRole(name)} aria-label={`Remove ${name}'s request`}>
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {requested.length > 1 && (
                  <button type="button" className="btn ghost sm" onClick={props.onClearLocks}>
                    Clear all requests
                  </button>
                )}
              </div>
            )}
          </details>
          {outlook.perGame > 0 && (
            <details className="night adjust" open={outOpen} onToggle={(e) => setOutOpen(e.currentTarget.open)}>
              <summary>
                <span className="nt">Who sits out</span>
                <span className="nmeta">
                  {outlook.perGame} {outlook.perGame === 1 ? 'sits' : 'sit'} out each game
                </span>
                <svg className="gl chev" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              {outOpen && (
                <div className="nbody">
                  <p>{sitOutSentences(outlook).join(' ')}</p>
                  <p className="note">Sit-outs {outTonight ? 'so far' : 'on earlier nights'}, next in line first:</p>
                  <ul className="og-line">
                    {line.map((e) => (
                      <li key={e.name}>
                        <span className="adjname">{e.name}</span>
                        {e.safe && <span className="adjtag locktag">plays next</span>}
                        <small>{outTonight ? `${e.tonight} tonight, ${e.past} earlier` : e.past}</small>
                      </li>
                    ))}
                  </ul>
                  <p className="note">
                    Decided before any teams are made: anyone who sat out their last game plays, then fewest sit-outs tonight, then fewest on
                    earlier nights, then a fair draw. Ratings play no part. Later games tonight follow the same order.
                  </p>
                </div>
              )}
            </details>
          )}
        </div>
      </section>
      <div className="actionbar">
        <div className="wrap ab-row">
          <div className="games" role="group" aria-label="Number of games">
            <span>Games</span>
            <div className="tabs">
              {[1, 2, 3].map((g) => (
                <button key={g} type="button" className="tab" aria-pressed={games === g} onClick={() => props.onGames(g)}>
                  {g}
                </button>
              ))}
            </div>
          </div>
          <p className="ab-msg" aria-live="polite">
            {props.error || msg}
          </p>
          <button type="button" className="btn" onClick={props.onMake} disabled={short > 0 || busy}>
            {busy ? 'Making teams…' : 'Make teams'}
          </button>
        </div>
      </div>
    </>
  );
}
