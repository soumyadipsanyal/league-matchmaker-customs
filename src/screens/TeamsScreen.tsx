import { useEffect, useRef, useState } from 'react';
import { FaceOff } from '../components/FaceOff.tsx';
import { RiftBoard } from '../components/RiftBoard.tsx';
import { SwapBar } from '../components/SwapBar.tsx';
import { TeamNotes } from '../components/TeamNotes.tsx';
import { copyText } from '../lib/clipboard.ts';
import { plural } from '../lib/format.ts';
import { ROLES, ROLE_NAME } from '../lib/roles.ts';
import type { Player, PublicPlayer } from '../lib/roster.ts';
import { beforeSwaps, canSwap, champsFor } from '../lib/swap.ts';
import { champName, gameView, teamsToText, type Placement, type Teams } from '../lib/teams.ts';

export interface SaveStatus {
  /** Which lineup this status is about. */
  key: string;
  state: 'saving' | 'saved' | 'error';
  message: string;
}

interface Props {
  teams: Teams | null;
  pub: Map<string, PublicPlayer>;
  rated: Map<string, Player> | null;
  drop: number;
  gameIndex: number;
  onGame: (i: number) => void;
  onShuffle: () => void;
  /** Two players in the game on screen trade places. For the organiser only, like undoing it. */
  onSwap: (a: string, b: string) => void;
  onUndoSwap: () => void;
  busy: boolean;
  notice: string;
  /** Unlocked with the master password: Swap players and Save are available. */
  organiser: boolean;
  /** If the game on screen is already in today's record, its number there (else 0). */
  savedAs: number;
  /** The number the game on screen would get if saved now: tonight's saved games + 1. */
  nextSave: number;
  /** The game in tonight's record this one was saved as before it was changed by hand (else 0). */
  updates: number;
  saveStatus: SaveStatus | null;
  onSave: () => void;
  onUpdate: () => void;
}

/** Copies some text, and says for a moment whether it worked. Each button keeps its own feedback. */
function CopyButton({ label, text, className }: { label: string; text: () => string; className: string }) {
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    const ok = await copyText(text());
    setCopied(ok ? 'ok' : 'fail');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(''), 2500);
  }

  return (
    <button type="button" className={className} onClick={copy}>
      {copied === 'ok' ? 'Copied' : copied === 'fail' ? "Couldn't copy" : label}
    </button>
  );
}

export function TeamsScreen({
  teams,
  pub,
  rated,
  drop,
  gameIndex,
  onGame,
  onShuffle,
  onSwap,
  onUndoSwap,
  busy,
  notice,
  organiser,
  savedAs,
  nextSave,
  updates,
  saveStatus,
  onSave,
  onUpdate,
}: Props) {
  /** Swapping by hand: names can be tapped. */
  const [swapping, setSwapping] = useState(false);
  /** The first of the two, once tapped, and the game it was tapped in. */
  const [first, setFirst] = useState<{ name: string; board: string } | null>(null);

  function swapMode(on: boolean) {
    setSwapping(on);
    setFirst(null);
  }
  // Swapping is the organiser's alone, so locking ends it, half-made swap and all.
  if (swapping && !organiser) swapMode(false);

  const game = teams?.games[Math.min(gameIndex, teams.games.length - 1)] ?? null;
  const view = game && rated ? gameView(game, rated, drop, teams?.adjust) : null;
  const before = organiser && teams && game?.swaps?.length && rated ? gameView(beforeSwaps(game, champsFor(rated, teams.allowed)), rated, drop, teams.adjust) : null;
  const saving = saveStatus?.state === 'saving';
  const board = `${teams?.seq ?? 0}:${gameIndex}`;
  const picked = swapping && first?.board === board ? first.name : null;

  function pick(name: string) {
    if (!game) return;
    if (picked !== null && canSwap(game, picked, name)) {
      onSwap(picked, name);
      setFirst(null);
    } else {
      // The first of two, the same one again (cancel), or a second one who's sitting out too (start again from them).
      setFirst(picked === name ? null : { name, board });
    }
  }

  const name = (p: Placement) => (p.champ ? champName(pub, p.name, p.champ) : '');
  const unlocked = Boolean(rated);

  const label = game
    ? `Game ${gameIndex + 1} on the board. ` +
      ROLES.map((r, k) => `${ROLE_NAME[r]}: ${game.blue[k].name} for blue, ${game.red[k].name} for red`).join('. ')
    : "Summoner's Rift board, waiting for teams";

  return (
    <section className="band">
      <div className="wrap">
        <div className="teams-head">
          <h1>Teams</h1>
          {teams && teams.games.length > 1 && (
            <div className="tabs" role="group" aria-label="Choose a game">
              {teams.games.map((_, i) => (
                <button key={i} type="button" className="tab" aria-pressed={i === gameIndex} onClick={() => onGame(i)}>
                  Game {i + 1}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="stage">
          <RiftBoard game={game} view={view} animKey={board} champName={name} label={label} />
          <section className="sheet" aria-labelledby="sheet-title">
            {teams && game ? (
              <>
                <div className="sh-head">
                  <div>
                    <h2 id="sheet-title">{teams.games.length > 1 ? `Game ${gameIndex + 1} of ${teams.games.length}` : 'The game'}</h2>
                    <div className="pills">
                      <span className="pill">{plural(teams.players.length, 'player')}</span>
                      <span className="pill">{teams.allowed.length ? plural(teams.allowed.length, 'one-trick') + ' allowed' : 'No one-tricks'}</span>
                      {!unlocked && <span className="pill lockpill">Ratings hidden</span>}
                    </div>
                  </div>
                </div>
                <FaceOff
                  game={game}
                  view={view}
                  pub={pub}
                  champName={name}
                  adjust={teams.adjust}
                  locks={teams.locks}
                  pick={swapping ? { picked, disabled: busy || saving, onPick: pick } : undefined}
                />
                {organiser && (
                  <SwapBar
                    teams={teams}
                    gameIndex={gameIndex}
                    pub={pub}
                    swapping={swapping}
                    picked={picked}
                    now={view}
                    before={before}
                    disabled={busy || saving}
                    onUndo={onUndoSwap}
                  />
                )}
                <div className="act">
                  <CopyButton label="Copy teams" className="btn" text={() => teamsToText(teams, pub)} />
                  {teams.games.length > 1 && (
                    // Keyed by game, so "Copied" never shows for a game that wasn't.
                    <CopyButton
                      key={gameIndex}
                      label={`Copy game ${gameIndex + 1}`}
                      className="btn ghost"
                      text={() => teamsToText(teams, pub, gameIndex)}
                    />
                  )}
                  <button type="button" className="btn ghost" onClick={onShuffle} disabled={busy}>
                    {busy ? 'Shuffling…' : 'Shuffle'}
                  </button>
                  {organiser && (
                    <button type="button" className="btn ghost" onClick={() => swapMode(!swapping)}>
                      {swapping ? 'Done swapping' : 'Swap players'}
                    </button>
                  )}
                  {organiser && updates > 0 && (
                    <button type="button" className="btn savebtn" onClick={onUpdate} disabled={saving} title="Correct this game in today's match history">
                      Update game {updates}
                    </button>
                  )}
                  {organiser && (
                    <button
                      type="button"
                      className={`btn ${updates > 0 ? 'ghost' : 'savebtn'}`}
                      onClick={onSave}
                      disabled={savedAs > 0 || saving}
                      title="Add this game to today's match history"
                    >
                      {/* With two save buttons, the line underneath says which one is at work. */}
                      {saving && updates === 0 ? 'Saving…' : savedAs > 0 ? `Saved as game ${savedAs}` : `Save as game ${nextSave}`}
                    </button>
                  )}
                </div>
                {organiser && updates > 0 && !saveStatus && (
                  <p className="note">
                    You saved this as game {updates} before changing it. Update game {updates} to correct that one, or save this as another game.
                  </p>
                )}
                {organiser && saveStatus && (
                  <p className={`note savenote ${saveStatus.state}`} role="status">
                    {saveStatus.message}
                  </p>
                )}
                <p className="note" aria-live="polite">
                  {notice ||
                    (teams.games.length > 1
                      ? 'Copy teams copies every game as plain text for the group chat; Copy game copies just the one on screen. Neither includes ratings.'
                      : 'Copy teams copies every game as plain text for the group chat, without ratings.')}
                </p>
                <TeamNotes teams={teams} gameIndex={gameIndex} pub={pub} showSwaps={organiser} />
              </>
            ) : (
              <div className="pre">
                <h2 id="sheet-title">No teams yet</h2>
                <p className="sub">Pick who's playing on the Tonight screen, then press Make teams. The magnets slide into their lanes here.</p>
                <a className="btn" href="#tonight">
                  Pick players
                </a>
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
