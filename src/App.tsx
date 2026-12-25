import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import lockedRoster from './data/roster.locked.json';
import recordsJson from './data/match-records.json';
import statsJson from './data/match-stats.json';
import sitOutHistoryJson from './data/sitout-history.json';
import saveLockJson from './data/save-lock.json';
import { Footer } from './components/Footer.tsx';
import { Backdrop } from './components/Icons.tsx';
import { Header, SCREENS, type Screen } from './components/Header.tsx';
import { UnlockDialog } from './components/UnlockDialog.tsx';
import { runMatch } from './engine/client.ts';
import { DEFAULT_STEP_DROP, STEP_DROP_MAX, STEP_DROP_MIN } from './engine/constants.ts';
import { lineupKey } from './engine/lineup.ts';
import { drawSitOrder, sitOrderFromGames } from './engine/rotation.ts';
import { buildMatchPlayers, cleanAdjustments, type Adjustments } from './lib/adjust.ts';
import { cleanLocks, type RoleLocks } from './lib/locks.ts';
import { backgroundFiles } from './lib/assets.ts';
import { markNightDone, readRecords, saveGame, SaveError, updateGame, type SaveTarget } from './lib/github.ts';
import { nightLabel } from './lib/history.ts';
import { attendance } from './lib/ledger.ts';
import { decryptJson, WrongPasswordError } from './lib/lock.ts';
import {
  currentNight,
  emptyRecords,
  mergeRecords,
  knownGames,
  nightState,
  pastSitOuts,
  playerHistory,
  recentlyFinished,
  recordKey,
  toRecordGame,
  validateRecords,
  validateSitOutHistory,
  type RecordsFile,
  type SitOutHistory,
} from './lib/records.ts';
import type { StatsFile } from './lib/stats.ts';
import { mergeRoster, type LockedRosterFile, type SecretRoster } from './lib/roster.ts';
import { playerFromHash } from './lib/routes.ts';
import type { SaveLockFile, SaveSecret } from './lib/savelock.ts';
import { unscrambleJson } from './lib/scramble.ts';
import { load, save } from './lib/storage.ts';
import { champsFor, owedAfter, swapPlayers, undoSwap, type ChampFor } from './lib/swap.ts';
import { validTeams, type Teams, type TeamsGame } from './lib/teams.ts';
import { HistoryScreen } from './screens/HistoryScreen.tsx';
import { PlayerScreen } from './screens/PlayerScreen.tsx';
import { RosterScreen } from './screens/RosterScreen.tsx';
import { StatsScreen } from './screens/StatsScreen.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { TeamsScreen, type SaveStatus } from './screens/TeamsScreen.tsx';
import { TonightScreen } from './screens/TonightScreen.tsx';

const LOCKED = lockedRoster as unknown as LockedRosterFile;
const PUBLIC = LOCKED.players;
const PUB_BY_NAME = new Map(PUBLIC.map((p) => [p.name, p]));
/** Ratings for making teams: always available, only shown once unlocked. */
const ROSTER = new Map(mergeRoster(PUBLIC, unscrambleJson<SecretRoster>(LOCKED.scrambled)).map((p) => [p.name, p]));
const NAMES = new Set(PUBLIC.map((p) => p.name));
const MAINS = new Map(PUBLIC.map((p) => [p.name, p.mains]));
const OT_IDS = new Set(PUBLIC.flatMap((p) => p.ot.map((o) => `${p.name}:${o.key}`)));
const playerOf = (otId: string) => otId.slice(0, otId.lastIndexOf(':'));

const SAVE_LOCK = saveLockJson as unknown as SaveLockFile;
const TARGET: SaveTarget = { repo: SAVE_LOCK.repo, branch: SAVE_LOCK.branch, path: SAVE_LOCK.path };
/** The records as built into this version of the site. */
const BUNDLED_RECORDS: RecordsFile = validateRecords(recordsJson).length ? emptyRecords() : (recordsJson as RecordsFile);
/** Sit-outs on nights that weren't saved game by game. */
const SITOUT_HISTORY: SitOutHistory = validateSitOutHistory(sitOutHistoryJson, NAMES).length ? { nights: [] } : (sitOutHistoryJson as SitOutHistory);
/** A fair random number in [0, 1), for drawing who sits out. */
const fairRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** The scoreboards typed in for Stats: also say who played where on nights that weren't saved game by game. */
const STATS_FILE = statsJson as unknown as StatsFile;
/** Nights whose stats have been typed in. */
const STATS_NIGHTS = new Set(STATS_FILE.nights.map((n) => n.date));

/** What "All matches done" is doing, for the organiser. */
interface FinishStatus {
  state: 'saving' | 'saved' | 'error';
  message: string;
}

interface SavedSelection {
  players: string[];
  ots: string[];
  games: number;
  /** Tonight's adjustments: percentage lower, by player. */
  adjust?: Adjustments;
  /** Tonight's requested roles, by player. */
  locks?: RoleLocks;
  /** "Use today's match record" is pressed in. */
  useRecord?: boolean;
}

/** The screen in the address, and the player if it's a player's page ("#player/Darky"). */
function readRoute(): { screen: Screen; player: string | null } | null {
  const player = playerFromHash(window.location.hash);
  if (player !== null) return { screen: 'player', player };
  const h = window.location.hash.replace(/^#\/?/, '');
  return SCREENS.some((s) => s.id === h) ? { screen: h as Screen, player: null } : null;
}

function initialSelection() {
  const s = load<SavedSelection>('selection');
  return {
    players: new Set((s?.players ?? []).filter((n) => NAMES.has(n))),
    ots: new Set((s?.ots ?? []).filter((id) => OT_IDS.has(id))),
    games: s && [1, 2, 3].includes(s.games) ? s.games : 3,
    adjust: cleanAdjustments(s?.adjust, NAMES),
    locks: cleanLocks(s?.locks, NAMES),
    useRecord: s?.useRecord === true,
  };
}

interface SavedSettings {
  drop: number;
  /** 'random', 'none' or a file under assets/backgrounds/. */
  background: string;
}

function initialSettings(): SavedSettings {
  const s = load<Partial<SavedSettings>>('settings');
  const d = s?.drop;
  const b = s?.background;
  return {
    drop: typeof d === 'number' && d >= STEP_DROP_MIN && d <= STEP_DROP_MAX ? d : DEFAULT_STEP_DROP,
    background: b === 'none' || (typeof b === 'string' && backgroundFiles.includes(b)) ? b : 'random',
  };
}

/** The latest copy of the records this device has seen (from GitHub or its own saves). */
function initialRecordsCache(): RecordsFile {
  const c = load<unknown>('records-cache');
  return c && validateRecords(c).length === 0 ? (c as RecordsFile) : emptyRecords();
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new SaveError("GitHub didn't answer in time.")), ms))]);

/** Chosen once per visit, so "random" doesn't change while you use the app. */
const RANDOM_BACKGROUND = backgroundFiles.length ? backgroundFiles[Math.floor(Math.random() * backgroundFiles.length)] : null;

export function App() {
  const [screen, setScreen] = useState<Screen>(() => readRoute()?.screen ?? 'tonight');
  /** Whose page is open, on the player screen. */
  const [profile, setProfile] = useState<string | null>(() => readRoute()?.player ?? null);
  const [unlocked, setUnlocked] = useState(false);
  /** Set when the master password was used: the organiser's save token (or null if not set up). */
  const [organiser, setOrganiser] = useState<{ token: string | null } | null>(null);
  // The last unlock on this visit, so Unlock after Lock needs no password again.
  // In memory only: a refresh (or closing the tab) forgets it, and it's never saved on the device.
  const remembered = useRef<{ organiser: { token: string | null } | null } | null>(null);
  const [finishStatus, setFinishStatus] = useState<FinishStatus | null>(null);
  const [dialog, setDialog] = useState(false);
  const [sel] = useState(initialSelection);
  const [selected, setSelected] = useState<Set<string>>(sel.players);
  const [ots, setOts] = useState<Set<string>>(sel.ots);
  const [games, setGames] = useState<number>(sel.games);
  const [adjust, setAdjust] = useState<Adjustments>(sel.adjust);
  const [locks, setLocks] = useState<RoleLocks>(sel.locks);
  const [useRecord, setUseRecord] = useState<boolean>(sel.useRecord);
  // Who was off their main role in the last game of teams made on this visit.
  // Kept in memory only, so a refresh starts afresh.
  const [owed, setOwed] = useState<string[]>([]);
  // Whether teams were made on this visit: until then, who's owed a main role comes from earlier nights.
  const [madeThisVisit, setMadeThisVisit] = useState(false);
  const [settings] = useState(initialSettings);
  const [drop, setDrop] = useState<number>(settings.drop);
  const [background, setBackground] = useState<string>(settings.background);
  const [teams, setTeams] = useState<Teams | null>(() => validTeams(load('teams'), NAMES));
  const [gameIndex, setGameIndex] = useState(0);
  const [busy, setBusy] = useState<'' | 'make' | 'shuffle'>('');
  const [makeError, setMakeError] = useState('');
  const [notice, setNotice] = useState('');
  const [recordsCache, setRecordsCache] = useState<RecordsFile>(initialRecordsCache);
  const [recordsNote, setRecordsNote] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null);

  // Screens show numbers only when given this.
  const rated = unlocked ? ROSTER : null;
  // The performance scores and the Rankings tab are the organiser's alone: the normal password doesn't show them.
  const showScores = organiser !== null;
  const records = useMemo(() => mergeRecords(BUNDLED_RECORDS, recordsCache), [recordsCache]);
  // Tonight's night: carries on until the organiser presses "All matches done".
  const today = currentNight(records);
  const tonight = records.nights.find((n) => n.date === today);
  const todayState = useMemo(() => nightState(tonight, MAINS), [tonight]);
  const finished = recentlyFinished(records);
  // Each player's own last game (played or sat out), across nights; tonight's saved games only with "Use today's match record".
  const pastGames = useMemo(() => knownGames(records, STATS_FILE), [records]);
  const historyNow = useMemo(() => playerHistory(useRecord ? pastGames : pastGames.filter((g) => g.date !== today), MAINS), [pastGames, useRecord, today]);
  // What the next Make teams will draw the sit-outs from, for the "Who sits out" outlook: the same numbers make() passes on.
  const sitOut = useMemo(
    () => ({
      past: pastSitOuts(records, SITOUT_HISTORY, today),
      tonight: useRecord ? { satOut: todayState.satOut, lastOut: historyNow.lastOut } : madeThisVisit ? undefined : { satOut: {}, lastOut: historyNow.lastOut },
    }),
    [records, today, useRecord, madeThisVisit, todayState, historyNow],
  );
  // Who was at the most recent night on record, for picking the same players again.
  const lastNight = useMemo(() => {
    const night = attendance(records, STATS_FILE, SITOUT_HISTORY, PUBLIC)[0];
    const names = night?.names.filter((n) => NAMES.has(n)) ?? [];
    return night && names.length ? { label: nightLabel(night.date), names } : null;
  }, [records]);

  useEffect(() => {
    const onHash = () => {
      const r = readRoute();
      if (r) {
        setScreen(r.screen);
        setProfile(r.player);
        window.scrollTo({ top: 0 });
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(
    () => save('selection', { players: [...selected], ots: [...ots], games, adjust, locks, useRecord } satisfies SavedSelection),
    [selected, ots, games, adjust, locks, useRecord],
  );
  useEffect(() => save('settings', { drop, background } satisfies SavedSettings), [drop, background]);
  useEffect(() => save('records-cache', recordsCache), [recordsCache]);
  const backdrop = background === 'none' ? null : background === 'random' ? RANDOM_BACKGROUND : background;
  useEffect(
    () =>
      save(
        'teams',
        teams
          ? {
              games: teams.games,
              players: teams.players,
              allowed: teams.allowed,
              adjust: teams.adjust,
              priority: teams.priority,
              history: teams.history,
              sitOrder: teams.sitOrder,
              roleCounts: teams.roleCounts,
              locks: teams.locks,
            }
          : null,
      ),
    [teams],
  );

  /** Today's record straight from GitHub (so saves from any device count at once). */
  const refreshRecords = useCallback(async (): Promise<RecordsFile> => {
    try {
      const { file } = await withTimeout(readRecords(TARGET, organiser?.token), 6000);
      setRecordsCache(file);
      setRecordsNote('');
      return mergeRecords(BUNDLED_RECORDS, file);
    } catch {
      setRecordsNote("Couldn't reach GitHub just now, so this uses the games this device knows about.");
      return mergeRecords(BUNDLED_RECORDS, recordsCache);
    }
  }, [organiser, recordsCache]);

  useEffect(() => {
    if (useRecord) void refreshRecords();
    // Only when the button is pressed in (or on load with it pressed in).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useRecord]);

  const go = (s: Screen) => {
    if (window.location.hash !== `#${s}`) window.location.hash = s;
    setScreen(s);
  };

  const unlock = useCallback(async (password: string) => {
    // Try both locks at once: the normal password opens the ratings, the master password the organiser's lock.
    const [normal, master] = await Promise.allSettled([decryptJson<SecretRoster>(LOCKED.lock, password), decryptJson<SaveSecret>(SAVE_LOCK.lock, password)]);
    if (master.status === 'fulfilled') {
      remembered.current = { organiser: { token: master.value.token } };
      setOrganiser({ token: master.value.token });
      setUnlocked(true);
      setDialog(false);
      return;
    }
    if (normal.status === 'fulfilled') {
      remembered.current = { organiser: null };
      setOrganiser(null);
      setUnlocked(true);
      setDialog(false);
      return;
    }
    const err = normal.reason instanceof WrongPasswordError ? normal.reason : master.reason;
    throw err instanceof Error ? err : new WrongPasswordError();
  }, []);

  const lock = () => {
    setUnlocked(false);
    setOrganiser(null);
    setSaveStatus(null);
    setFinishStatus(null);
    setNotice('');
  };

  /** Unlock again without the password if this visit already unlocked, at the same level. */
  const onLockClick = () => {
    if (unlocked) lock();
    else if (remembered.current) {
      setOrganiser(remembered.current.organiser);
      setUnlocked(true);
    } else setDialog(true);
  };

  async function make() {
    const names = PUBLIC.filter((p) => selected.has(p.name)).map((p) => p.name);
    if (names.length < 10) return;
    const allowed = new Set([...ots].filter((id) => selected.has(playerOf(id))));
    const tonight = cleanAdjustments(adjust, NAMES, names);
    // Requested roles, for whoever is in tonight.
    const tonightLocks = cleanLocks(locks, NAMES, names);
    setBusy('make');
    setMakeError('');
    try {
      const known = useRecord ? await refreshRecords() : records;
      const night = currentNight(known);
      // Each player's own past games: their last game (however many they missed since), and their recent off-roles.
      const past = playerHistory(
        knownGames(known, STATS_FILE).filter((g) => useRecord || g.date !== night),
        MAINS,
      );
      let priority: string[];
      let history: Teams['history'];
      if (useRecord) {
        history = { satOut: nightState(known.nights.find((n) => n.date === night), MAINS).satOut, lastOut: past.lastOut };
        priority = past.owed;
      } else if (madeThisVisit) {
        // Carry on from the teams made earlier on this visit.
        priority = owed;
      } else {
        history = { satOut: {}, lastOut: past.lastOut };
        priority = past.owed;
      }
      priority = priority.filter((n) => names.includes(n));
      const roleCounts = Object.fromEntries(Object.entries(past.offRoles).filter(([n]) => names.includes(n)));
      // Who sits out is drawn first, before any teams: fewest sit-outs on earlier nights first,
      // an equal chance for everyone level on that. Only then are the teams balanced.
      const sitOrder = drawSitOrder(names, pastSitOuts(known, SITOUT_HISTORY, currentNight(known)), fairRandom);
      const res = await runMatch({
        players: buildMatchPlayers(names, ROSTER, allowed, drop, tonight),
        games,
        mode: 'make',
        priority,
        history,
        sitOrder,
        roleCounts,
        locks: tonightLocks,
      });
      setTeams((t) => ({
        games: res.games.map((g) => ({ blue: g.blue, red: g.red, out: g.out })),
        players: names,
        allowed: [...allowed],
        adjust: tonight,
        priority,
        history,
        sitOrder,
        roleCounts,
        locks: tonightLocks,
        seq: (t?.seq ?? 0) + 1,
      }));
      setOwed(res.owed);
      setMadeThisVisit(true);
      setGameIndex(0);
      setNotice('');
      setSaveStatus(null);
      go('teams');
    } catch (e) {
      setMakeError(`Couldn't make teams: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  }

  async function shuffle() {
    if (!teams) return;
    setBusy('shuffle');
    setNotice('');
    try {
      const allowed = new Set(teams.allowed);
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      const res = await runMatch({
        players: buildMatchPlayers(teams.players, ROSTER, allowed, drop, teams.adjust),
        games: teams.games.length,
        mode: 'shuffle',
        seed,
        avoid: teams.games.map(lineupKey),
        priority: teams.priority,
        history: teams.history,
        // Same sit-outs as when the teams were made: Shuffle only changes the teams.
        sitOrder: teams.sitOrder ?? sitOrderFromGames(teams.players, teams.games.map((g) => g.out)),
        roleCounts: teams.roleCounts,
        // Requested roles stay as they were.
        locks: teams.locks,
      });
      if (!res.changed) {
        setNotice('No other lineup is close enough to the fairest one, so these teams stay.');
      } else {
        setTeams((t) => (t ? { ...t, games: res.games.map((g) => ({ blue: g.blue, red: g.red, out: g.out })), seq: t.seq + 1 } : t));
        setOwed(res.owed);
        setSaveStatus(null);
        setNotice('Shuffled. Every game is still within 0.5 of its fairest lineup.');
      }
    } catch (e) {
      setNotice(`Couldn't shuffle: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  }

  /** Organiser only: changes the game on screen by hand. Two players trade places, or the last swap is undone; the other games stay as they are. */
  function changeShown(change: (g: TeamsGame, champFor: ChampFor) => TeamsGame) {
    if (!organiser || !teams || !shownGame) return;
    const changed = change(shownGame, champsFor(ROSTER, teams.allowed));
    if (changed === shownGame) return;
    // If tonight's record has the lineup as it was, remember that: saving can then correct that game instead of adding one.
    const saved = savedAs > 0 ? recordKey(toRecordGame(shownGame)) : shownGame.saved;
    const next = { ...teams, games: teams.games.map((g) => (g === shownGame ? { ...changed, saved } : g)) };
    setTeams(next);
    setOwed(owedAfter(next, ROSTER));
    setNotice('');
    setSaveStatus(null);
  }

  /** Organiser only: adds the game on screen to today's match record on GitHub, or puts it in place of the version saved before it was changed by hand. */
  async function saveShown(update = false) {
    if (!organiser || !teams || !shownGame) return;
    const game = toRecordGame(shownGame);
    const key = recordKey(game);
    if (!organiser.token) {
      setSaveStatus({ key, state: 'error', message: "Saving isn't set up yet: the GitHub save token still needs adding (see the README, npm run set-save-token)." });
      return;
    }
    setSaveStatus({ key, state: 'saving', message: update ? `Updating game ${updates} on GitHub…` : 'Saving to GitHub…' });
    try {
      // The night is worked out from the records on GitHub, so it carries on tonight's games
      // until "All matches done" is pressed.
      const res =
        update && shownGame.saved
          ? await updateGame(TARGET, organiser.token, today, shownGame.saved, game)
          : await saveGame(TARGET, organiser.token, (file) => currentNight(file), game);
      setRecordsCache(res.file);
      setFinishStatus(null);
      setSaveStatus({
        key,
        state: 'saved',
        message: res.already
          ? `Already saved as game ${res.number} of ${nightLabel(res.date)}.`
          : `${update ? 'Updated' : 'Saved as'} game ${res.number} of ${nightLabel(res.date)}. It shows in Match history for everyone in about 2 minutes.`,
      });
    } catch (e) {
      setSaveStatus({ key, state: 'error', message: e instanceof SaveError ? e.message : `Couldn't save: ${(e as Error).message}` });
    }
  }

  /** Organiser only: marks tonight "all matches done" on GitHub (or reopens it). */
  async function finishNight() {
    if (!organiser || !tonight || tonight.games.length === 0) return;
    if (!organiser.token) {
      setFinishStatus({ state: 'error', message: "Saving isn't set up yet: the GitHub save token still needs adding (see the README, npm run set-save-token)." });
      return;
    }
    const done = tonight.done !== true;
    const label = nightLabel(tonight.date);
    const sure = window.confirm(
      done
        ? `Mark ${label} as all matches done?\n\nEveryone will see that tonight's games are over and will be up in Match history and Stats soon. The next game saved starts a new night.`
        : `Reopen ${label}?\n\nGames saved next will go back into it.`,
    );
    if (!sure) return;
    setFinishStatus({ state: 'saving', message: done ? 'Marking tonight as done…' : 'Reopening tonight…' });
    try {
      const res = await markNightDone(TARGET, organiser.token, tonight.date, done);
      setRecordsCache(res.file);
      setFinishStatus({
        state: 'saved',
        message: done ? `${label}: all matches done. Everyone sees it in about 2 minutes.` : `${label} is open again.`,
      });
    } catch (e) {
      setFinishStatus({ state: 'error', message: e instanceof SaveError ? e.message : `Couldn't save: ${(e as Error).message}` });
    }
  }

  const toggle = (set: Set<string>, item: string) => {
    const next = new Set(set);
    if (next.has(item)) next.delete(item);
    else next.add(item);
    return next;
  };

  const shownGame = teams ? teams.games[Math.min(gameIndex, teams.games.length - 1)] : null;
  const todaysGames = tonight?.games ?? [];
  const savedAs = shownGame ? todaysGames.findIndex((g) => recordKey(g) === recordKey(toRecordGame(shownGame))) + 1 : 0;
  // Saved tonight, then changed by hand: the saved game this one could correct.
  const updates = shownGame?.saved && !savedAs ? todaysGames.findIndex((g) => recordKey(g) === shownGame.saved) + 1 : 0;

  return (
    <>
      {backdrop && <Backdrop path={backdrop} />}
      <Header screen={screen} unlocked={unlocked} organiser={Boolean(organiser)} onLockClick={onLockClick} />
      <main>
        {screen === 'tonight' && (
          <TonightScreen
            players={PUBLIC}
            rated={rated}
            selected={selected}
            ots={ots}
            games={games}
            busy={busy === 'make'}
            error={makeError}
            onTogglePlayer={(n) => setSelected((s) => toggle(s, n))}
            onToggleOt={(id) => setOts((s) => toggle(s, id))}
            onSelectAll={() => setSelected(new Set(NAMES))}
            onClear={() => setSelected(new Set())}
            onGames={setGames}
            adjust={adjust}
            owed={useRecord || !madeThisVisit ? historyNow.owed : owed}
            useRecord={useRecord}
            onUseRecord={() => setUseRecord((u) => !u)}
            today={{ label: nightLabel(today), games: todayState.games, lastOut: historyNow.lastOut, owed: historyNow.owed, note: recordsNote }}
            organiser={Boolean(organiser)}
            finish={{ done: tonight?.done === true, canFinish: (tonight?.games.length ?? 0) > 0, status: finishStatus }}
            onFinish={finishNight}
            finished={finished ? { label: nightLabel(finished.date), statsUp: STATS_NIGHTS.has(finished.date) } : null}
            onAdjust={(name, pct) => setAdjust((a) => cleanAdjustments({ ...a, [name]: pct }, NAMES))}
            onResetAdjust={() => setAdjust({})}
            locks={locks}
            onLock={(name, role) => setLocks((l) => cleanLocks({ ...l, [name]: role }, NAMES))}
            onUnlockRole={(name) =>
              setLocks((l) => {
                const next = { ...l };
                delete next[name];
                return next;
              })
            }
            onClearLocks={() => setLocks({})}
            sitOut={sitOut}
            lastNight={lastNight}
            onPick={(names) => setSelected(new Set(names.filter((n) => NAMES.has(n))))}
            onMake={make}
          />
        )}
        {screen === 'teams' && (
          <TeamsScreen
            teams={teams}
            pub={PUB_BY_NAME}
            rated={rated}
            drop={drop}
            gameIndex={teams ? Math.min(gameIndex, teams.games.length - 1) : 0}
            onGame={(i) => {
              setGameIndex(i);
              setSaveStatus(null);
            }}
            onShuffle={shuffle}
            onSwap={(a, b) => changeShown((g, champFor) => swapPlayers(g, a, b, champFor))}
            onUndoSwap={() => changeShown(undoSwap)}
            busy={busy === 'shuffle'}
            notice={notice}
            organiser={Boolean(organiser)}
            savedAs={savedAs}
            // Numbered by tonight's record, not by the game tabs of this Make teams.
            nextSave={todaysGames.length + 1}
            updates={updates}
            saveStatus={saveStatus && shownGame && saveStatus.key === recordKey(toRecordGame(shownGame)) ? saveStatus : null}
            onSave={() => saveShown()}
            onUpdate={() => saveShown(true)}
          />
        )}
        {screen === 'history' && <HistoryScreen records={records} showScores={showScores} />}
        {screen === 'stats' && <StatsScreen rated={rated} drop={drop} showScores={showScores} />}
        {screen === 'player' && <PlayerScreen name={profile ?? ''} players={PUBLIC} rated={rated} drop={drop} records={records} showScores={showScores} />}
        {screen === 'roster' && <RosterScreen players={PUBLIC} rated={rated} drop={drop} records={records} />}
        {screen === 'settings' && <SettingsScreen players={PUBLIC} drop={drop} onDrop={setDrop} background={background} onBackground={setBackground} />}
      </main>
      <Footer drop={drop} />
      <UnlockDialog open={dialog} onClose={() => setDialog(false)} onUnlock={unlock} />
    </>
  );
}
