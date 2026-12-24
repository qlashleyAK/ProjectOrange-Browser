import { arenaInfo, ARENAS, BUILD_VERSION, CLASS_LIST, CLASSES, todayChallenge, type ClassId } from '@orange/shared';
import { copyText } from '../hud/hud';
import type { LeaderboardWindow, PilotProfile, ServerApi } from '../net/api';
import type { OrbPlace } from '../render/orb';
import { resetSettings, saveSettings, settings, touchMode, type Settings } from '../settings';
import { menuLayout, type ScreenSize } from './layout';

export interface MainMenuActions {
  offline: boolean;
  quickPlay: () => void;
  /** join today's daily challenge room */
  daily: () => void;
  /** a duel was found — join its room */
  rankedFound: (room: string) => void;
  practice: () => void;
  createPrivate: () => void;
  joinPrivate: (code: string) => void;
  mapChanged: (id: string) => void;
  /** the reachable game server's API, or null when there is none (offline: practice still works) */
  api: () => ServerApi | null;
}

const DAILY_MODES: Record<string, string> = { survival: 'Survival', 'score-attack': 'Score Attack', 'mine-run': 'Mine Run' };
const DAILY_BLURB: Record<string, string> = {
  survival: 'outlast the waves, no respawns', 'score-attack': '5 minutes, highest score', 'mine-run': 'fly the checkpoints, weapons offline',
};
type BoardTab = LeaderboardWindow | 'daily';
const RANKS = ['Nugget', 'Ensign', 'Lieutenant JG', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'Commander', 'Admiral'];

export interface PauseActions {
  resume: () => void;
  leave: () => void;
  inviteLink: string | null;
  online: boolean;
}

export interface MenuAction { label: string; fn: () => void }

/** What the menu is asking, for a front end that can't show DOM (the cockpit's own menu in VR). */
export type MenuState =
  | { kind: 'hidden' }
  | { kind: 'main'; actions: MainMenuActions; room: string | null }
  | { kind: 'pause'; actions: PauseActions }
  | { kind: 'message'; title: string; sub: string; actions: MenuAction[] };

const KEYS: [string, string][] = [
  ['W / S', 'Thrust forward / back'], ['A / D', 'Strafe (double-tap: dodge)'], ['Space / Z', 'Up / down'],
  ['Mouse', 'Pitch / yaw'], ['Q / E', 'Roll'], ['Shift', 'Boost'], ['F', 'Brake'], ['V + dir', 'Dodge'],
  ['LMB', 'Primary fire'], ['RMB', 'Hold to lock, release to fire'], ['R / MMB', 'Repel'], ['G / Mouse 4', 'Class ability'],
  ['X', 'Flight Assist toggle'], ['C', '1st / 3rd person'], ['Tab', 'Scoreboard (hold)'], ['H', 'Debug overlay'],
  ['1–4', 'Pick ship (when dead)'], ['Esc', 'Menu / release mouse'],
];

const TOUCH_HELP: [string, string][] = [
  ['Left thumb', 'Move stick — appears where you touch'], ['Right side', 'Drag to look'], ['FIRE', 'Hold to shoot — drag it to aim'],
  ['LOCK', 'Hold to lock, release to fire missiles'], ['BOOST / BRAKE', 'Hold'], ['UP / DOWN', 'Climb / dive'],
  ['DODGE', 'Toward the stick'], ['ABILITY / REPEL', 'Tap'], ['☰ / ≡', 'Menu / scoreboard'],
];

/** the wordmark's leaf, growing from the top of the O */
const LEAF = '<svg class="leaf" viewBox="0 0 60 34" aria-hidden="true"><path d="M3 31C5 13 24 1 57 3 55 22 32 35 9 30L4 34Z"/><path class="vein" d="M7 30C18 19 32 11 49 7"/></svg>';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

function button(parent: HTMLElement, label: string, sub: string, onClick: () => void, primary = false, cls = ''): HTMLButtonElement {
  const b = h('button', `btn${primary ? ' primary' : ''}${cls ? ` ${cls}` : ''}`, parent, `${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}`);
  b.addEventListener('click', onClick);
  return b;
}

/** Main menu, pause menu, settings and status screens (DOM overlay). */
export class Menu {
  previewMap = false;
  yaw = 0;
  pitch = 0;
  private root: HTMLDivElement;
  private panel: HTMLDivElement;
  private back: (() => void) | null = null;
  regionText = '';
  /** "N pilots online · M in matches", or null when unknown (no server) */
  presenceText: string | null = null;
  isOpen = false;
  /** which screen is showing ('main', 'pause', 'settings', ...; null when hidden) — read by the repro harness probe */
  screen: string | null = null;
  private size: ScreenSize = 'main';
  /** where the orange behind this screen sits, in CSS pixels */
  orb: OrbPlace;
  state: MenuState = { kind: 'hidden' };
  /** opens the cockpit in a headset; null when this browser has none (then no button is shown) */
  enterVr: (() => void) | null = null;
  /** why the headset didn't start, under the button that tried */
  vrError: string | null = null;

  constructor(container: HTMLElement) {
    this.root = h('div', 'menu hidden', container);
    this.panel = h('div', 'menu-panel interactive', this.root);
    this.orb = this.layout();
    addEventListener('resize', () => { this.orb = this.layout(); });
    // keyboard-first: ↑/↓ walk the buttons and fields of the open screen, Enter/Space activate (native)
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      const t = e.target;
      if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === 'range')) return;
      const items = [...this.panel.querySelectorAll<HTMLElement>('button:not(:disabled), input[type=text]')].filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]!.focus();
    });
  }

  /** Fit the text column inside the orange for the current screen and window. */
  private layout(): OrbPlace {
    const { orb, pad, column, top } = menuLayout(this.size, innerWidth, innerHeight);
    const set = (name: string, px: number) => this.root.style.setProperty(name, `${px.toFixed(1)}px`);
    set('--orb-x', orb.x); set('--orb-y', orb.y); set('--orb-r', orb.r);
    set('--pad', pad); set('--column', column); set('--top', top);
    return orb;
  }

  /** Clear the panel and start a screen; returns the column that sits on the orange. */
  private open(screen: string, size: ScreenSize = 'main'): HTMLDivElement {
    // re-rendering the same screen (a settings tab, the ping arriving) shouldn't replay its entrance
    this.root.classList.toggle('enter', this.screen !== screen);
    this.screen = screen;
    this.size = size;
    this.orb = this.layout();
    this.root.dataset.size = size;
    this.isOpen = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('menu-open');
    this.panel.innerHTML = '';
    // focus the screen's main action once it's built, so Enter does the obvious thing
    queueMicrotask(() => {
      if (this.screen !== screen) return;
      (this.panel.querySelector<HTMLElement>('.btn.primary') ?? this.panel.querySelector<HTMLElement>('.btn'))?.focus({ preventScroll: true });
    });
    return h('div', 'column', this.panel);
  }

  /** Update the presence line in place (no re-render: keeps focus and typed text). */
  setPresence(text: string | null): void {
    this.presenceText = text;
    const el = this.panel.querySelector<HTMLElement>('.presence');
    if (el) { el.textContent = text ?? ''; el.classList.toggle('hidden', !text); }
  }

  /** Redraw the open screen if something it offers has changed; screens with typing in them are left alone. */
  refresh(): void {
    if (this.screen === 'main' && this.state.kind === 'main') this.showMain(this.state.actions, this.state.room);
    else if (this.screen === 'pause' && this.state.kind === 'pause') this.showPause(this.state.actions);
  }

  private vrButton(p: HTMLElement): void {
    if (this.enterVr) button(p, 'Enter VR', this.vrError ?? 'Fly from inside the cockpit', this.enterVr, false, 'vr');
  }

  hide(): void { this.state = { kind: 'hidden' }; this.isOpen = false; this.screen = null; this.root.classList.add('hidden'); document.body.classList.remove('menu-open'); this.back = null; }

  /** Esc inside a sub-screen returns to the previous screen; returns false if there is none. */
  goBack(): boolean { if (!this.back) return false; const b = this.back; this.back = null; b(); return true; }

  showMain(a: MainMenuActions, roomFromUrl: string | null): void {
    if (!CLASS_LIST.some((c) => c.id === settings.lastClass)) settings.lastClass = 'dart';
    const p = this.open('main');
    p.classList.add('front');
    this.back = null;
    this.state = { kind: 'main', actions: a, room: roomFromUrl };
    h('h1', '', p, `<span>Project</span> <strong>${LEAF}Orange</strong>`);
    const pres = h('div', 'presence', p, esc(this.presenceText ?? ''));
    pres.classList.toggle('hidden', !this.presenceText);
    const fields = h('div', 'fields', p);
    const commit = this.nameRow(fields);

    const map = arenaInfo(settings.arena);
    const mapRow = h('div', 'row', fields);
    h('label', '', mapRow, 'Arena').htmlFor = 'map-select';
    const sel = h('select', '', mapRow) as HTMLSelectElement;
    for (const m of ARENAS) { const o = h('option', '', sel, esc(m.name)) as HTMLOptionElement; o.value = m.id; }
    sel.id = 'map-select';
    sel.value = map.id;
    sel.addEventListener('change', () => {
      commit();
      settings.arena = sel.value; saveSettings();
      this.previewMap = true;
      a.mapChanged(sel.value);
      this.showMain(a, roomFromUrl);
    });

    const toMain = () => this.showMain(a, roomFromUrl);
    const list = h('div', 'main-btns', p);
    const { offline } = a;
    if (!offline) {
      if (roomFromUrl) button(list, `Join room ${roomFromUrl}`, 'Private match from your invite link', () => { commit(); a.joinPrivate(roomFromUrl); }, true);
      button(list, 'Quick Match', this.regionText || 'Join the fullest public match', () => { commit(); a.quickPlay(); }, !roomFromUrl);
      const today = todayChallenge();
      button(list, 'Daily challenge', `${DAILY_MODES[today.mode]}: ${DAILY_BLURB[today.mode]}`, () => { commit(); a.daily(); });
      button(list, 'Ranked', '1v1 duels on a rank ladder, season 1', () => { commit(); this.showRanked(a, toMain); });
    }
    button(list, 'Practice vs bots', `${map.name}, offline, ${settings.botSkill} bots`, () => { commit(); a.practice(); }, offline);
    if (!offline) button(list, 'Private match', 'Create a room or join by code', () => { commit(); this.showPrivate(a, toMain); });
    this.vrButton(list);
    const more = h('div', 'btn-row', p);
    if (offline) {
      button(more, 'Flight controls', '', () => { commit(); this.showControls(toMain); });
    } else {
      button(more, 'Leaderboards', '', () => { commit(); this.showLeaderboards(a, toMain); });
      button(more, 'Profile', '', () => { commit(); this.showProfile(a, toMain); });
    }
    button(more, 'Settings', '', () => { commit(); this.showSettings(toMain); });
    // 4012 is the produce code for a large navel orange
    h('div', 'sticker', this.panel, `<span>Project Orange</span><b>#4012</b><span class="build-id">Build ${esc(BUILD_VERSION)}</span>`).title = __BUILD_TIME__;
    const stage = h('div', 'stage', this.panel);
    const tabs = h('div', 'stage-tabs', stage);
    const hangar = h('button', '', tabs, 'Hangar');
    const scout = h('button', '', tabs, 'Arena preview');
    const orbit = h('div', 'orbit', stage);
    orbit.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      orbit.setPointerCapture(e.pointerId);
      let x = e.clientX, y = e.clientY;
      orbit.onpointermove = (move) => {
        if (move.pointerId !== e.pointerId) return;
        this.yaw += (move.clientX - x) * .012;
        this.pitch = Math.max(-1.7, Math.min(1.12, this.pitch + (move.clientY - y) * .01));
        x = move.clientX; y = move.clientY;
      };
    };
    orbit.onlostpointercapture = () => { orbit.onpointermove = null; };
    const readout = h('div', 'readout', stage);
    const info = h('div', 'ship-data', readout);
    info.setAttribute('aria-live', 'polite');
    const roster = h('div', 'ship-list', readout);
    const choices = CLASS_LIST.map((c) => {
      const b = h('button', '', roster, esc(c.name));
      b.onclick = () => {
        if (settings.lastClass !== c.id) {
          settings.lastClass = c.id; saveSettings();
        }
        this.yaw = this.pitch = 0;
        display(false);
      };
      return b;
    });
    const display = (preview: boolean) => {
      this.previewMap = preview;
      hangar.setAttribute('aria-pressed', String(!preview));
      scout.setAttribute('aria-pressed', String(preview));
      orbit.classList.toggle('hidden', preview);
      const c = CLASSES[settings.lastClass];
      for (const cls of CLASS_LIST) choices[cls.index]!.setAttribute('aria-pressed', String(cls === c));
      info.innerHTML = preview
        ? `<b>${esc(map.name)}</b><p>${esc(map.blurb)}</p>`
        : `<b>${esc(c.name)}</b><p>${esc(c.archetype)}</p>
           <div class="specs"><span>Speed<strong>${c.maxSpeed.fwd} <i>m/s</i></strong></span>
           <span>Hull<strong>${c.hull}</strong></span><span>Shield<strong>${c.shield}</strong></span></div>
           <p class="kit">${esc(c.primary.name)}, ${esc(c.secondary.name)}, ${esc(c.ability.name)}</p>`;
    };
    hangar.onclick = () => display(false);
    scout.onclick = () => display(true);
    display(this.previewMap);
  }

  /** Pilot name field; returns a commit() that saves what's typed (call before leaving the screen). */
  private nameRow(p: HTMLElement): () => void {
    const row = h('div', 'row', p);
    h('label', '', row, 'Pilot name').htmlFor = 'pilot-name';
    const name = h('input', '', row) as HTMLInputElement;
    name.id = 'pilot-name'; name.type = 'text'; name.maxLength = 16; name.placeholder = 'Pilot'; name.value = settings.name;
    const commit = () => { settings.name = name.value.trim().slice(0, 16); saveSettings(); };
    name.addEventListener('change', commit);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); name.blur(); } });
    return commit;
  }

  showPrivate(a: MainMenuActions, back: () => void): void {
    const p = this.open('private');
    this.back = back;
    h('h2', '', p, 'Private match');
    h('div', 'sub', p, 'Friends join with the code or the invite link. Bots fill empty slots until they arrive.');
    button(p, 'Create private room', `Starts on ${arenaInfo(settings.arena).name}, with a code and an invite link`, a.createPrivate, true);
    const jr = h('div', 'row', p);
    const code = h('input', '', jr) as HTMLInputElement;
    code.type = 'text'; code.placeholder = 'Room code'; code.maxLength = 12;
    code.className = 'code';
    const jb = h('button', 'btn', jr, 'Join');
    jb.classList.add('small');
    const join = () => { const c = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c) a.joinPrivate(c); };
    jb.addEventListener('click', join);
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
    button(p, 'Back', '', back, false, 'back');
  }

  showRanked(a: MainMenuActions, back: () => void): void {
    const p = this.open('ranked', 'wide');
    this.back = back;
    h('h2', '', p, 'Ranked');
    h('div', 'sub', p, 'One on one, first to 12 kills. The top pilot each season holds the CAG title.');
    h('div', 'ranks', p, RANKS.map((r) => `<span>${esc(r)}</span>`).join(''));

    const api = a.api();
    const status = h('div', 'sub', p, '');
    const pollNote = h('div', 'sub', p, '');
    let searching = false;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const stopPolling = () => { if (timer) { clearTimeout(timer); timer = null; } };
    // the menu only keeps one screen: stop as soon as this one is gone
    const alive = () => !cancelled && this.screen === 'ranked';

    const poll = async () => {
      if (!alive() || !api) return;
      try {
        const r = await api.rankedJoin(settings.token || `anon-${Math.random().toString(36).slice(2, 10)}`, settings.name || 'Pilot');
        if (!alive()) return;
        if (r.status === 'matched' && r.room) {
          stopPolling();
          status.innerHTML = `Opponent found: <b>${esc(r.opponent ?? '?')}</b> — entering the arena…`;
          a.rankedFound(r.room);
          return;
        }
        status.innerHTML = `Searching for an opponent… <b>${r.position ?? 1}</b> in queue · your rating: <b>${r.elo ?? 1200}</b>`;
      } catch {
        if (alive()) status.innerHTML = 'Queue unavailable — the duel service is offline. Try again shortly.';
      }
      if (alive()) { pollNote.textContent = 'The queue times out after 2 idle minutes. Leave and rejoin to search again.'; timer = setTimeout(poll, 2500); }
    };

    const findBtn = button(p, 'Find a duel', 'Matched by rating when a pilot is waiting', () => {
      if (searching || !api) return;
      searching = true;
      findBtn.disabled = true;
      findBtn.textContent = 'Searching…';
      cancelBtn.classList.remove('hidden');
      status.textContent = 'Joining the queue…';
      void poll();
    }, true);

    const cancelBtn = button(p, 'Leave the queue', '', () => {
      cancelled = true;
      stopPolling();
      void api?.rankedLeave(settings.token).catch(() => {});
      this.showRanked(a, back); // reset the screen
    });
    cancelBtn.classList.add('hidden');

    // the ladder
    const board = h('div', 'board', p, '<div class="sub">Loading the ladder…</div>');
    if (api) {
      api.ranks(20).then((rows) => {
        if (!alive()) return;
        board.innerHTML = rows.length
          ? rows.map((r, i) => `<div class="lb-row${r.handle === (settings.name || 'Pilot') ? ' me' : ''}"><span class="lb-rank">${i + 1}</span><span class="lb-name">${esc(r.handle)}</span><span class="lb-rank-name">${esc(r.rank)}</span><span class="lb-num">${r.elo}</span><span class="lb-num">${r.wins}/${r.duels}</span></div>`).join('')
          : '<div class="sub">No duels fought yet. The first CAG in history is still up for grabs.</div>';
      }).catch(() => { if (alive()) board.innerHTML = '<div class="sub">The ladder is offline.</div>'; });
    } else {
      board.innerHTML = '<div class="sub">Ranked needs the game server. Practice vs bots works offline.</div>';
    }

    button(p, 'Back', '', () => { cancelled = true; stopPolling(); void api?.rankedLeave(settings.token).catch(() => {}); back(); }, false, 'back');
  }

  showLeaderboards(a: MainMenuActions, back: () => void, win: BoardTab = 'week'): void {
    const p = this.open('leaderboards', 'wide');
    this.back = back;
    h('h2', '', p, 'Leaderboards');
    const tabs = h('div', 'tabs', p);
    const names: [BoardTab, string][] = [['daily', 'Daily'], ['day', 'Today'], ['week', 'This week'], ['alltime', 'All time']];
    for (const [id, label] of names) {
      const b = h('button', id === win ? 'on' : '', tabs, label);
      b.addEventListener('click', () => this.showLeaderboards(a, back, id));
    }
    const body = h('div', 'board', p, '<div class="sub">Loading…</div>');
    const daily = h('div', 'sub daily', p, '');
    button(p, 'Back', '', back, false, 'back');
    const api = a.api();
    if (!api) { body.innerHTML = '<div class="sub">Leaderboards need the game server. Practice vs bots works offline.</div>'; return; }
    const screen = this.screen;
    if (win === 'daily') {
      const c = todayChallenge();
      api.dailyLeaderboard(c.date).then((rows) => {
        if (this.screen !== screen) return;
        if (!rows.length) { body.innerHTML = `<div class="sub">No runs on today's ${DAILY_MODES[c.mode]} yet. Set the score to beat.</div>`; return; }
        const me = settings.name.trim().toLowerCase();
        body.innerHTML = `<table><thead><tr><th>#</th><th>Pilot</th><th>Score</th><th>Kills</th><th>Deaths</th><th>Oranges</th></tr></thead><tbody>${
          rows.map((r, i) => `<tr${me && r.handle.toLowerCase() === me ? ' class="me"' : ''}><td>${i + 1}</td><td>${esc(r.handle)}</td><td>${r.score}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.oranges}</td></tr>`).join('')
        }</tbody></table>`;
      }).catch(() => { if (this.screen === screen) body.innerHTML = '<div class="sub">Couldn\'t reach the daily board. Try again in a moment.</div>'; });
    } else api.leaderboard(win).then((rows) => {
      if (this.screen !== screen) return;
      if (!rows.length) { body.innerHTML = '<div class="sub">No finished matches in this window yet. Be the first on the board.</div>'; return; }
      const me = settings.name.trim().toLowerCase();
      body.innerHTML = `<table><thead><tr><th>#</th><th>Pilot</th><th>Kills</th><th>Deaths</th><th>K/D</th><th>Wins</th><th>Matches</th></tr></thead><tbody>${
        rows.map((r, i) => `<tr${me && r.handle.toLowerCase() === me ? ' class="me"' : ''}><td>${i + 1}</td><td>${esc(r.handle)}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${(r.kills / Math.max(1, r.deaths)).toFixed(2)}</td><td>${r.wins}</td><td>${r.matches}</td></tr>`).join('')
      }</tbody></table>`;
    }).catch(() => { if (this.screen === screen) body.innerHTML = '<div class="sub">Couldn\'t reach the leaderboards. Try again in a moment.</div>'; });
    api.daily().then((d) => {
      if (this.screen === screen) daily.textContent = `Today's daily challenge: ${DAILY_MODES[d.mode] ?? d.mode} · seed ${d.seed.toString(16).toUpperCase()}`;
    }).catch(() => {});
  }

  showProfile(a: MainMenuActions, back: () => void): void {
    const p = this.open('profile', 'wide');
    this.back = back;
    h('h2', '', p, 'Profile');
    this.nameRow(p);
    const body = h('div', 'profile', p, '<div class="sub">Loading…</div>');
    h('div', 'sub', p, 'No account: your pilot lives in this browser. Clearing site data starts a new one.');
    button(p, 'Back', '', back, false, 'back');
    const api = a.api();
    if (!settings.token) { body.innerHTML = '<div class="sub">Fly one online match and your stats start here.</div>'; return; }
    if (!api) { body.innerHTML = '<div class="sub">Your stats live on the game server, which isn\'t reachable right now.</div>'; return; }
    const screen = this.screen;
    api.profile(settings.token).then((pr) => {
      if (this.screen !== screen) return;
      body.innerHTML = pr ? profileHtml(pr) : '<div class="sub">No finished online matches yet. Your stats appear after your first one.</div>';
    }).catch(() => { if (this.screen === screen) body.innerHTML = '<div class="sub">Couldn\'t load your stats. Try again in a moment.</div>'; });
  }

  showPause(a: PauseActions): void {
    const p = this.open('pause');
    this.back = null;
    this.state = { kind: 'pause', actions: a };
    h('h2', '', p, a.online ? 'Menu' : 'Paused');
    if (a.online) h('div', 'sub', p, 'The match keeps running while this menu is open.');
    button(p, 'Resume', 'Click to recapture the mouse', a.resume, true);
    this.vrButton(p);
    if (a.inviteLink) {
      const link = a.inviteLink;
      button(p, 'Copy invite link', link, () => void copyText(link).then(() => { const b = p.querySelector('.copied'); if (b) b.textContent = 'Copied!'; }));
      h('div', 'sub copied', p, '');
    }
    button(p, 'Settings', '', () => this.showSettings(() => this.showPause(a)));
    button(p, 'Controls', '', () => this.showControls(() => this.showPause(a)));
    button(p, 'Leave match', '', a.leave);
  }

  showControls(back: () => void): void {
    const p = this.open('controls', 'wide');
    this.back = back;
    h('h2', '', p, 'Controls');
    if (touchMode()) {
      h('div', 'keys', p).innerHTML = TOUCH_HELP.map(([a, b]) => `<div><b>${esc(a)}</b>${esc(b)}</div>`).join('');
      h('div', 'sub', p, 'Keyboard + mouse and gamepads work too — switch in Settings → Controls.');
      button(p, 'Back', '', back, false, 'back');
      return;
    }
    const k = h('div', 'keys', p);
    k.innerHTML = KEYS.map(([a, b]) => `<div><b>${esc(a)}</b>${esc(b)}</div>`).join('');
    h('div', 'sub', p, 'Gamepad: standard mapping — sticks fly, triggers fire, bumpers climb/dive, A + stick dodges.');
    button(p, 'Back', '', back, false, 'back');
  }

  showMessage(title: string, sub: string, actions: MenuAction[] = []): void {
    const p = this.open(`message:${title}`);
    this.back = null;
    this.state = { kind: 'message', title, sub, actions };
    h('h2', '', p, esc(title));
    if (sub) h('div', 'sub', p, esc(sub));
    actions.forEach((x, i) => button(p, x.label, '', x.fn, i === 0));
  }

  showSettings(back: () => void, tab: 'controls' | 'video' | 'audio' | 'access' | 'game' = 'controls'): void {
    const p = this.open('settings', 'wide');
    this.back = back;
    h('h2', '', p, 'Settings');
    const tabs = h('div', 'tabs', p);
    const names: [typeof tab, string][] = [['controls', 'Controls'], ['video', 'Video'], ['audio', 'Audio'], ['access', 'Accessibility'], ['game', 'Gameplay']];
    for (const [id, label] of names) {
      const b = h('button', id === tab ? 'on' : '', tabs, label);
      b.addEventListener('click', () => this.showSettings(back, id));
    }
    const body = h('div', 'options', p);
    const range = (label: string, key: keyof Settings, min: number, max: number, step: number, fmt = (v: number) => v.toFixed(2)) => {
      const row = h('div', 'row', body);
      h('label', '', row, esc(label));
      const inp = h('input', '', row) as HTMLInputElement;
      inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step);
      inp.value = String(settings[key]);
      inp.setAttribute('aria-label', label);
      const out = h('output', '', row, fmt(settings[key] as number));
      const fill = () => inp.style.setProperty('--fill', `${(100 * (Number(inp.value) - min)) / (max - min)}%`);
      fill();
      inp.addEventListener('input', () => {
        fill();
        (settings as unknown as Record<string, unknown>)[key] = Number(inp.value);
        out.textContent = fmt(Number(inp.value));
        saveSettings();
      });
    };
    const check = (label: string, key: keyof Settings) => {
      const row = h('div', 'row', body);
      const lab = h('label', '', row, esc(label));
      lab.className = 'toggle';
      const inp = h('input', '', row) as HTMLInputElement;
      inp.setAttribute('aria-label', label);
      inp.type = 'checkbox'; inp.checked = settings[key] as boolean;
      inp.addEventListener('change', () => { (settings as unknown as Record<string, unknown>)[key] = inp.checked; saveSettings(); });
      lab.addEventListener('click', () => inp.click());
    };
    const select = (label: string, key: keyof Settings, opts: [string, string][]) => {
      const row = h('div', 'row', body);
      h('label', '', row, esc(label));
      const sel = h('select', '', row) as HTMLSelectElement;
      sel.setAttribute('aria-label', label);
      for (const [v, l] of opts) { const o = h('option', '', sel, esc(l)) as HTMLOptionElement; o.value = v; }
      sel.value = String(settings[key]);
      sel.addEventListener('change', () => { (settings as unknown as Record<string, unknown>)[key] = sel.value; saveSettings(); });
    };

    switch (tab) {
      case 'controls':
        select('Control scheme', 'controls', [['auto', 'Auto (touch on phones)'], ['touch', 'Touch screen'], ['kbm', 'Keyboard + mouse']]);
        if (touchMode()) range('Touch look speed', 'touchLook', 0.3, 3, 0.05);
        range('Mouse sensitivity', 'sensitivity', 0.05, 5, 0.05);
        select('Mouse mode', 'mouseMode', [['direct', 'Direct (default)'], ['joystick', 'Virtual joystick (trackpads)']]);
        check('Invert pitch', 'invertPitch');
        check('Invert yaw', 'invertYaw');
        check('Invert roll', 'invertRoll');
        check('Flight Assist on by default', 'assistDefault');
        check('Auto-level (gentle roll return)', 'autoLevel');
        range('Controller deadzone', 'deadzone', 0, 0.5, 0.01);
        range('Controller response curve', 'responseCurve', 1, 3, 0.05);
        break;
      case 'video':
        select('Quality', 'quality', [['auto', 'Auto'], ['low', 'Low'], ['default', 'Default'], ['high', 'High']]);
        range('Field of view (horizontal)', 'fov', 60, 120, 1, (v) => `${v}°`);
        check('Camera shake', 'cameraShake');
        check('Third-person camera by default', 'thirdPerson');
        break;
      case 'audio':
        range('Master volume', 'masterVolume', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`);
        range('Effects volume', 'sfxVolume', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`);
        range('Music volume', 'musicVolume', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`);
        break;
      case 'access':
        check('Reduce flashing', 'reduceFlashing');
        check('High-contrast reticle', 'highContrastReticle');
        range('HUD scale', 'hudScale', 0.75, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`);
        check('Lead indicator', 'leadPip');
        check('Damage numbers', 'damageNumbers');
        break;
      case 'game':
        select('Practice bot skill', 'botSkill', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]);
        break;
    }
    const foot = h('div', 'btn-row foot', p);
    button(foot, 'Back', '', back, false, 'back');
    button(foot, 'Reset to defaults', '', () => { resetSettings(); this.showSettings(back, tab); }, false, 'back');
  }
}

function profileHtml(p: PilotProfile): string {
  const fav = p.classes[0];
  const favName = fav && fav.classId in CLASSES ? CLASSES[fav.classId as ClassId].name : '—';
  const acc = p.shots > 0 ? `${Math.round((100 * p.hits) / p.shots)}%` : '—';
  const hours = p.seconds / 3600;
  const stat = (label: string, value: string | number) => `<div><b>${esc(String(value))}</b><span>${esc(label)}</span></div>`;
  return `<div class="stats">${[
    stat('Matches', p.matches), stat('Wins', p.wins), stat('Kills', p.kills), stat('Deaths', p.deaths),
    stat('K/D', (p.kills / Math.max(1, p.deaths)).toFixed(2)), stat('Assists', p.assists), stat('Accuracy', acc),
    stat('Oranges', p.oranges), stat('Peak power', p.peak_power), stat('Best finish', p.best_placement ? `#${p.best_placement}` : '—'),
    stat('Favorite ship', favName), stat('Flight time', hours >= 1 ? `${hours.toFixed(1)} h` : `${Math.round(p.seconds / 60)} min`),
  ].join('')}</div>`;
}
