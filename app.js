(() => {
'use strict';

/* =====================================================================
   Helpers & storage
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const pad = n => String(n).padStart(2, '0');
const fmt = s => pad(Math.floor(s / 60)) + ':' + pad(s % 60);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full / blocked */ } }
};

const THEMES = ['sunset', 'ocean', 'forest', 'violet', 'midnight'];

let cfg = Object.assign({ rounds: 8, work: 20, rest: 10 }, store.get('tabata.cfg', {}));
let settings = Object.assign(
  { volume: 1, muted: false, voice: true, awake: true, prep: 3, audioMode: 'playback', theme: 0 },
  store.get('tabata.settings', {})
);
let presets = store.get('tabata.presets', []);
if (!Array.isArray(presets)) presets = [];

const saveCfg = () => store.set('tabata.cfg', cfg);
const saveSettings = () => store.set('tabata.settings', settings);
const savePresets = () => store.set('tabata.presets', presets);

const totalTime = c => c.rounds * c.work + Math.max(0, c.rounds - 1) * (c.rest > 0 ? c.rest : 0);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
}

/* =====================================================================
   Screens & navigation
   ===================================================================== */
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
}

let pushed = false;
function pushTimerState() {
  if (!pushed) { history.pushState({ t: 1 }, ''); pushed = true; }
}
function leaveTimer() {
  if (pushed) history.back();       // popstate handler does the rest
  else { stopRun(true); show('setup'); }
}
window.addEventListener('popstate', () => {
  pushed = false;
  closeModal();
  stopRun(true);
  show('setup');
});

/* =====================================================================
   Setup screen
   ===================================================================== */
function refreshSetup() {
  $('#v-rounds').textContent = cfg.rounds;
  $('#v-work').textContent = fmt(cfg.work);
  $('#v-rest').textContent = fmt(cfg.rest);
  $('#total').textContent = 'Total time: ' + fmt(totalTime(cfg));
  $('#hint').textContent = 'Tap a box to change it · ' + APP_VERSION;
}

function applyTheme() {
  document.body.dataset.theme = THEMES[settings.theme % THEMES.length];
}

/* =====================================================================
   Dialog helpers
   ===================================================================== */
const modalRoot = $('#modal-root');
function closeModal() { modalRoot.replaceChildren(); }

function openDialog({ title, body, buttons, onClose }) {
  closeModal();
  const ov = el('div', 'overlay');
  const dlg = el('div', 'dialog');
  if (title) dlg.appendChild(el('h3', '', title));
  if (body) dlg.appendChild(body);
  if (buttons) {
    const foot = el('div', 'dlg-foot');
    buttons.forEach(b => {
      const btn = el('button', '', b.label);
      btn.onclick = () => b.onClick();
      foot.appendChild(btn);
    });
    dlg.appendChild(foot);
  }
  ov.appendChild(dlg);
  ov.addEventListener('pointerdown', e => { if (e.target === ov) { closeModal(); onClose && onClose(); } });
  modalRoot.appendChild(ov);
  return dlg;
}

/* ---------- wheel picker (like the original app) ---------- */
const ITEM_H = 34, VISIBLE = 5;
function openWheel({ title, items, index, customLabel, onCustom, onOK }) {
  const box = el('div', 'wheel-box');
  const wheel = el('div', 'wheel');
  wheel.style.height = ITEM_H * VISIBLE + 'px';
  const inner = el('div', 'wheel-inner');
  inner.style.padding = `${ITEM_H * 2}px 0`;
  items.forEach((it, i) => {
    const d = el('div', 'wheel-item', it.label);
    d.style.height = d.style.lineHeight = ITEM_H + 'px';
    d.onclick = () => wheel.scrollTo({ top: i * ITEM_H, behavior: 'smooth' });
    inner.appendChild(d);
  });
  wheel.appendChild(inner);
  box.append(wheel, el('div', 'wheel-lines'));

  const body = el('div');
  body.appendChild(box);
  if (customLabel) {
    const c = el('button', 'link', customLabel);
    c.onclick = onCustom;
    body.appendChild(c);
  }

  let cur = index, prev = index;
  const paint = () => {
    const f = wheel.scrollTop / ITEM_H;
    prev = cur;
    cur = clamp(Math.round(f), 0, items.length - 1);
    const kids = inner.children;
    const lo = Math.max(0, Math.min(prev, cur) - 4), hi = Math.min(kids.length - 1, Math.max(prev, cur) + 4);
    for (let i = lo; i <= hi; i++) {
      const dist = Math.abs(i - f);
      kids[i].style.opacity = Math.max(.12, 1 - dist * .42).toFixed(2);
      kids[i].classList.toggle('sel', i === cur);
    }
  };
  let raf = 0;
  wheel.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); });

  openDialog({
    body,
    title,
    buttons: [{ label: 'OK', onClick: () => { closeModal(); onOK(items[cur].value); } }]
  });
  wheel.scrollTop = index * ITEM_H;
  paint();
}

function secLabel(s) {
  if (s < 60) return s + (s === 1 ? ' second' : ' seconds');
  const m = Math.floor(s / 60), r = s % 60;
  return m + (m === 1 ? ' minute' : ' minutes') + (r ? ` ${r} s` : '');
}

function openTimePicker(field) {
  const min = field === 'work' ? 1 : 0;
  const cur = cfg[field];
  const max = Math.max(600, cur);
  const items = [];
  for (let s = min; s <= max; s++) items.push({ value: s, label: secLabel(s) });
  const apply = v => { cfg[field] = v; saveCfg(); refreshSetup(); };

  openWheel({
    title: field === 'work' ? 'Work time' : 'Rest time',
    items, index: cur - min,
    customLabel: 'Set custom time',
    onOK: apply,
    onCustom: () => {
      const body = el('div', 'body');
      const wrap = el('div', 'num2');
      const mk = (label, max, val) => {
        const l = el('label', '', label);
        const i = el('input'); i.type = 'number'; i.inputMode = 'numeric'; i.min = 0; i.max = max; i.value = val;
        l.appendChild(i); wrap.appendChild(l); return i;
      };
      const im = mk('Minutes', 99, Math.floor(cur / 60));
      const is = mk('Seconds', 59, cur % 60);
      body.appendChild(wrap);
      openDialog({
        title: 'Custom time', body,
        buttons: [
          { label: 'Cancel', onClick: closeModal },
          { label: 'OK', onClick: () => {
              const v = clamp((parseInt(im.value, 10) || 0) * 60 + (parseInt(is.value, 10) || 0), min, 5999);
              closeModal(); apply(v);
          } }
        ]
      });
      is.focus(); is.select();
    }
  });
}

function openRoundsPicker() {
  const cur = cfg.rounds;
  const max = Math.max(50, cur);
  const items = [];
  for (let n = 1; n <= max; n++) items.push({ value: n, label: n + (n === 1 ? ' round' : ' rounds') });
  const apply = v => { cfg.rounds = v; saveCfg(); refreshSetup(); };
  openWheel({
    title: 'Rounds', items, index: cur - 1,
    customLabel: 'Set custom number',
    onOK: apply,
    onCustom: () => {
      const body = el('div', 'body');
      const wrap = el('div', 'num2');
      const l = el('label', '', 'Rounds');
      const i = el('input'); i.type = 'number'; i.inputMode = 'numeric'; i.min = 1; i.max = 999; i.value = cur;
      l.appendChild(i); wrap.appendChild(l); body.appendChild(wrap);
      openDialog({
        title: 'Custom rounds', body,
        buttons: [
          { label: 'Cancel', onClick: closeModal },
          { label: 'OK', onClick: () => { const v = clamp(parseInt(i.value, 10) || 1, 1, 999); closeModal(); apply(v); } }
        ]
      });
      i.focus(); i.select();
    }
  });
}

/* =====================================================================
   Presets & backup
   ===================================================================== */
const presetSub = p => `${p.rounds} × ${p.work}s work / ${p.rest}s rest · ${fmt(totalTime(p))}`;

function openPresets() {
  const body = el('div', 'body');

  const saveRow = el('div', 'save-row');
  const nameIn = el('input'); nameIn.type = 'text'; nameIn.maxLength = 40;
  nameIn.placeholder = 'Name this timer…';
  nameIn.value = `${cfg.rounds} × ${cfg.work}/${cfg.rest}`;
  const saveBtn = el('button', '', 'Save');
  saveBtn.onclick = () => {
    const name = nameIn.value.trim() || `${cfg.rounds} × ${cfg.work}/${cfg.rest}`;
    presets.unshift({ id: Date.now().toString(36), name, rounds: cfg.rounds, work: cfg.work, rest: cfg.rest });
    savePresets(); renderList(); toast('Preset saved');
  };
  saveRow.append(nameIn, saveBtn);
  body.appendChild(saveRow);

  const list = el('div');
  body.appendChild(list);

  function renderList() {
    list.replaceChildren();
    if (!presets.length) { list.appendChild(el('div', 'empty', 'No saved presets yet')); return; }
    presets.forEach(p => {
      const row = el('div', 'preset');
      const main = el('button', 'p-main');
      main.append(el('div', 'p-name', p.name), el('div', 'p-sub', presetSub(p)));
      main.onclick = () => {
        cfg = { rounds: p.rounds, work: p.work, rest: p.rest };
        saveCfg(); refreshSetup(); closeModal(); toast('Loaded “' + p.name + '”');
      };
      const del = el('button', 'p-del', '✕');
      del.setAttribute('aria-label', 'Delete preset');
      del.onclick = () => {
        if (!confirm('Delete preset “' + p.name + '”?')) return;
        presets = presets.filter(x => x.id !== p.id); savePresets(); renderList();
      };
      row.append(main, del);
      list.appendChild(row);
    });
  }
  renderList();

  const wrap = el('div');
  wrap.style.overflowY = 'auto';
  wrap.append(body);
  const backup = el('button', 'link', 'Backup / restore presets');
  backup.onclick = openBackup;
  wrap.appendChild(backup);

  openDialog({ title: 'Presets', body: wrap, buttons: [{ label: 'Close', onClick: closeModal }] });
}

function openBackup() {
  const body = el('div', 'body');
  const info = el('div', 'field');
  const sp = el('span'); sp.textContent = 'Copy this text to save your presets, or paste a saved backup here and tap Import.';
  info.appendChild(sp);
  const ta = el('textarea');
  ta.value = JSON.stringify(presets, null, 1);
  ta.spellcheck = false;
  body.append(info, ta);
  openDialog({
    title: 'Backup / restore', body,
    buttons: [
      { label: 'Copy', onClick: async () => {
          try { await navigator.clipboard.writeText(ta.value); toast('Copied'); }
          catch { ta.select(); document.execCommand && document.execCommand('copy'); toast('Copied'); }
      } },
      { label: 'Import', onClick: () => {
          try {
            const arr = JSON.parse(ta.value);
            if (!Array.isArray(arr)) throw new Error('not a list');
            const clean = arr.filter(p => p && Number.isFinite(+p.rounds) && Number.isFinite(+p.work) && Number.isFinite(+p.rest))
              .map(p => ({
                id: String(p.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 5)),
                name: String(p.name || 'Preset').slice(0, 40),
                rounds: clamp(+p.rounds | 0, 1, 999), work: clamp(+p.work | 0, 1, 5999), rest: clamp(+p.rest | 0, 0, 5999)
              }));
            presets = clean; savePresets(); closeModal(); toast(`Imported ${clean.length} preset(s)`);
          } catch { toast('That text is not a valid backup'); }
      } },
      { label: 'Back', onClick: openPresets }
    ]
  });
}

/* =====================================================================
   Options
   ===================================================================== */
let voiceStatusEl = null;
function refreshVoiceStatus() {
  if (!voiceStatusEl || !voiceStatusEl.isConnected) return;
  const n = Object.keys(voiceBufs).length;
  voiceStatusEl.textContent = `Voice clips ${n}/${VOICE_NAMES.length} loaded · ${APP_VERSION}` + (voiceError && n < VOICE_NAMES.length ? ' · ' + voiceError : '');
}

function openOptions() {
  const body = el('div', 'body');

  const field = (label, sub, control) => {
    const f = el('div', 'field');
    const s = el('span'); s.textContent = label;
    if (sub) s.appendChild(Object.assign(el('small'), { textContent: sub }));
    f.append(s, control);
    body.appendChild(f);
  };
  const toggle = (key, onChange) => {
    const w = el('label', 'switch');
    const i = el('input'); i.type = 'checkbox'; i.checked = !!settings[key];
    i.onchange = () => { settings[key] = i.checked; saveSettings(); onChange && onChange(); };
    w.append(i, el('i'));
    return w;
  };

  const vol = el('input'); vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = .05; vol.value = settings.volume;
  vol.oninput = () => { settings.volume = +vol.value; saveSettings(); applyVolume(); };
  const volWrap = el('div', 'field'); volWrap.style.flexDirection = 'column'; volWrap.style.alignItems = 'stretch';
  volWrap.append(Object.assign(el('span'), { textContent: 'Volume' }), vol);
  body.appendChild(volWrap);

  field('Voice cues', '“Go”, “Work”, “Rest”, “Finish”', toggle('voice'));
  field('Keep screen on', 'Screen will not sleep during a workout', toggle('awake'));

  const prep = el('select');
  [0, 3, 5, 10].forEach(n => { const o = el('option', '', n ? n + ' sec' : 'None'); o.value = n; if (n === settings.prep) o.selected = true; prep.appendChild(o); });
  prep.onchange = () => { settings.prep = +prep.value; saveSettings(); };
  field('Get-ready countdown', null, prep);

  const mode = el('select');
  [['playback', 'Always play'], ['ambient', 'Mix with music']].forEach(([v, t]) => {
    const o = el('option', '', t); o.value = v; if (v === settings.audioMode) o.selected = true; mode.appendChild(o);
  });
  mode.onchange = () => { settings.audioMode = mode.value; saveSettings(); };
  field('Sound mode', 'iPhone: “Always play” ignores the silent switch but may pause music', mode);

  voiceStatusEl = el('div', 'empty');
  body.appendChild(voiceStatusEl);
  refreshVoiceStatus();
  const test = el('button', 'link', '▶ Test sounds');
  test.onclick = () => testSounds();
  body.appendChild(test);

  openDialog({ title: 'Options', body, buttons: [{ label: 'Close', onClick: closeModal }] });
}

/* =====================================================================
   Audio engine (Web Audio, scheduled on the audio clock)
   ===================================================================== */
let ctx = null, master = null, bus = null;

function ensureAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  if (!ctx._primed) {
    ctx._primed = true;
    try { const b = ctx.createBuffer(1, 1, 22050), n = ctx.createBufferSource(); n.buffer = b; n.connect(ctx.destination); n.start(0); } catch { /* */ }
  }
  loadVoices();
  try { if (navigator.audioSession) navigator.audioSession.type = settings.audioMode === 'ambient' ? 'ambient' : 'playback'; } catch { /* unsupported */ }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  applyVolume();
  return true;
}
function applyVolume() {
  if (master) master.gain.value = settings.muted ? 0 : settings.volume;
}
function newBus() {
  if (bus) { try { bus.disconnect(); } catch { /* */ } }
  bus = ctx.createGain();
  bus.connect(master);
}

function tone(when, freq, dur, { type = 'sine', gain = .5, harm = 0 } = {}) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(gain, when + .012);
  g.gain.setValueAtTime(gain, when + Math.max(.02, dur - .06));
  g.gain.linearRampToValueAtTime(0, when + dur);
  g.connect(bus);
  const mk = (f, vol, t) => {
    const o = ctx.createOscillator(); o.type = t; o.frequency.value = f;
    const gg = ctx.createGain(); gg.gain.value = vol;
    o.connect(gg); gg.connect(g); o.start(when); o.stop(when + dur + .03);
  };
  mk(freq, 1, type);
  if (harm) mk(freq * 3, harm, 'sine');
}

// Soft bell-like note: quick attack, exponential decay (used by the finish fanfare)
function bell(when, freq, dur, gain) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(.0001, when);
  g.gain.linearRampToValueAtTime(gain, when + .008);
  g.gain.exponentialRampToValueAtTime(.0001, when + dur);
  g.connect(bus);
  [['triangle', freq, 1], ['sine', freq * 2, .22]].forEach(([type, f, v]) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const gg = ctx.createGain(); gg.gain.value = v;
    o.connect(gg); gg.connect(g); o.start(when); o.stop(when + dur + .03);
  });
}

// Sounds modelled on the reference video
const SND = {
  beep:  w => tone(w, 440, .58, { type: 'triangle', gain: .55, harm: .12 }),   // 3-2-1 countdown
  ding:  w => tone(w, 1030, .8, { gain: .42 }),                                 // GO / start of rest / finish
  warn:  w => tone(w, 790, .9, { gain: .3 }),                                   // one second before rest ends
  chime: w => { tone(w, 660, .13, { gain: .4 }); tone(w + .14, 990, .3, { gain: .4 }); },  // work start (voice off)
  v_go:     w => playVoice(w, 'go'),
  v_work:   w => playVoice(w, 'work'),
  v_rest:   w => playVoice(w, 'rest'),
  v_finish: w => playVoice(w, 'finish'),
  // finish: rising C-major arpeggio, a held chord, then a little sparkle
  fanfare: w => {
    const arp = [523.25, 659.25, 783.99, 1046.5];
    arp.forEach((f, i) => bell(w + i * .11, f, .55, .26));
    arp.forEach(f => bell(w + .46, f, 1.7, .15));
    [1318.5, 1568, 2093].forEach((f, i) => bell(w + .78 + i * .13, f, .8, .11));
  }
};

// Voice cues are pre-recorded clips played through Web Audio (same path as the beeps).
// speechSynthesis is avoided on purpose: on iOS it fights Web Audio for the audio session.
const APP_VERSION = 'v7';
const VOICE_NAMES = ['go', 'work', 'rest', 'finish'];
const voiceBufs = {};
const voiceLoading = {};
let voiceError = '';
function loadVoices() {
  if (!ctx) return Promise.resolve();
  return Promise.all(VOICE_NAMES.map(n => {
    if (voiceBufs[n]) return null;
    if (voiceLoading[n]) return voiceLoading[n];
    voiceLoading[n] = fetch('audio/' + n + '.mp3')
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)))
      .then(buf => { voiceBufs[n] = buf; })
      .catch(err => { voiceError = n + ': ' + (err && err.message || err); })
      .finally(() => { delete voiceLoading[n]; });
    return voiceLoading[n];
  })).then(() => refreshVoiceStatus());
}
function playVoice(when, name) {
  const buf = voiceBufs[name];
  if (!buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(bus);
  src.start(when);
}

async function testSounds() {
  if (!ensureAudio()) { toast('Audio not supported'); return; }
  await loadVoices();
  newBus();
  const t = ctx.currentTime + .15;
  SND.beep(t); SND.beep(t + 1); SND.ding(t + 2.2); SND.warn(t + 3.4);
  if (settings.voice) { SND.v_work(t + 4.6); SND.v_rest(t + 5.8); } else SND.chime(t + 4.6);
  SND.fanfare(t + 7.2);
  if (settings.voice) SND.v_finish(t + 7.7);
  refreshVoiceStatus();
}

/* =====================================================================
   Timeline
   ===================================================================== */
function buildTimeline(c, prep) {
  const segs = [];
  let t = 0;
  if (prep > 0) { segs.push({ type: 'prep', start: 0, dur: prep }); t = prep; }
  for (let r = 1; r <= c.rounds; r++) {
    segs.push({ type: 'work', round: r, start: t, dur: c.work, first: r === 1 }); t += c.work;
    if (r < c.rounds && c.rest > 0) { segs.push({ type: 'rest', round: r, start: t, dur: c.rest }); t += c.rest; }
  }
  return { segs, total: t };
}

function buildEvents(tl) {
  const ev = [];
  const add = (t, snd, voice) => {
    if (snd) ev.push({ t, snd, sched: false });
    if (voice && settings.voice) ev.push({ t, snd: 'v_' + voice, sched: false });
  };
  tl.segs.forEach((s, i) => {
    const end = s.start + s.dur;
    const next = tl.segs[i + 1];
    if (s.type === 'prep') {
      for (let k = 0; k < s.dur; k++) add(s.start + k, 'beep');
    } else if (s.type === 'work') {
      // start of work
      if (s.first) add(s.start, 'ding', 'go');
      else add(s.start, settings.voice ? null : 'chime', 'work');
      // 3-2-1 beeps at the end of the work period
      for (let k = 3; k >= 1; k--) if (s.dur - k >= 1) add(end - k, 'beep');
      // end of work: start of rest, or finish
      if (!next) { add(end, 'fanfare'); add(end + .5, settings.voice ? 'v_finish' : null); }
      else if (next.type === 'rest') add(end, 'ding', 'rest');   // rest = 0 -> no rest cue at all
    } else if (s.type === 'rest') {
      if (s.dur >= 2) add(end - 1, 'warn');
    }
  });
  return ev.sort((a, b) => a.t - b.t);
}

/* =====================================================================
   Wake lock (keeps the screen on, like a video player)
   ===================================================================== */
let wl = null;
async function lockScreen() {
  if (!settings.awake || !('wakeLock' in navigator) || wl) return;
  try {
    wl = await navigator.wakeLock.request('screen');
    wl.addEventListener('release', () => { wl = null; });
  } catch { wl = null; }
}
function unlockScreen() {
  if (wl) { wl.release().catch(() => {}); wl = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !run) return;
  if (run.state === 'running' || run.state === 'paused' || run.state === 'idle') lockScreen();
  if (run.state === 'running' && ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
});

/* =====================================================================
   Run state machine
   ===================================================================== */
let run = null;       // { tl, events, state, from, base, pausedAt, interval, raf }
let cleanupTimer = 0;

const ARC_C = 2 * Math.PI * 102;
const PLAY_SVG = '<svg viewBox="0 0 64 64"><path d="M14 6l44 26-44 26z" fill="currentColor"/></svg>';

function prepareRun() {
  clearTimeout(cleanupTimer);
  stopRun(true);
  const tl = buildTimeline(cfg, settings.prep);
  run = { tl, events: buildEvents(tl), state: 'idle', from: 0, base: 0, pausedAt: 0, interval: 0, raf: 0 };
  renderIdle();
}

function elapsed() {
  if (!run) return 0;
  if (run.state === 'paused') return run.pausedAt;
  if (run.state === 'idle') return 0;
  return clamp(run.from + (clock() - run.base), 0, run.tl.total);
}
// Wall clock: independent of the audio clock, so the timer never stalls if iOS pauses audio.
const clock = () => performance.now() / 1000;
const LOOKAHEAD = .8;   // schedule sounds this many seconds ahead

function restartFrom(from, lead = .06) {
  run.from = from;
  run.base = clock() + lead;   // small pre-roll so the first sound is never cut
  if (ctx) newBus();            // drops anything already queued
  for (const e of run.events) {
    const past = e.t < from - 1e-6;
    e.fired = past;
    e.sched = past;
  }
}

// Queue sounds that are due within the lookahead window, using the wall clock as the master.
function scheduleSounds(now) {
  if (!ctx || !bus) return;
  if (ctx.state !== 'running') { ctx.resume().catch(() => {}); }
  for (const e of run.events) {
    if (e.sched || !e.snd) continue;
    const dt = e.t - now;
    if (dt > LOOKAHEAD) break;
    e.sched = true;
    SND[e.snd](ctx.currentTime + Math.max(0, dt));
  }
}

function beginRun() {
  if (!run || run.state !== 'idle') return;
  if (!ensureAudio()) toast('Audio is not supported on this browser');
  lockScreen();
  restartFrom(0, .25);
  run.state = 'running';
  $('#t-foot').textContent = 'Tap to pause';
  run.interval = setInterval(update, 200);
  const loop = () => { if (!run || run.state === 'done') return; update(); run.raf = requestAnimationFrame(loop); };
  loop();
}

function togglePause() {
  if (!run) return;
  if (run.state === 'running') {
    run.pausedAt = elapsed();
    run.state = 'paused';
    if (bus) { try { bus.disconnect(); } catch { /* */ } }   // silence anything queued
    $('#timer').classList.add('paused');
    $('#t-foot').textContent = 'Paused — tap to resume';
  } else if (run.state === 'paused') {
    ensureAudio();
    restartFrom(run.pausedAt);
    run.state = 'running';
    $('#timer').classList.remove('paused');
    $('#t-foot').textContent = 'Tap to pause';
  }
}

function currentSeg(now) {
  const segs = run.tl.segs;
  for (let i = 0; i < segs.length; i++) if (now < segs[i].start + segs[i].dur) return segs[i];
  return segs[segs.length - 1];
}

function skipRest() {
  if (!run || run.state !== 'running') return;
  const seg = currentSeg(elapsed());
  if (seg.type !== 'rest') return;
  restartFrom(seg.start + seg.dur);
  if (navigator.vibrate) navigator.vibrate(20);
}

function update() {
  if (!run || (run.state !== 'running' && run.state !== 'paused')) return;
  const now = elapsed();
  if (run.state === 'running') {
    scheduleSounds(now);
    if (now >= run.tl.total - 1e-6) { finishRun(); return; }
  }
  render(now);
}

function render(now) {
  const seg = currentSeg(now);
  const t = $('#timer');
  const rem = seg.start + seg.dur - now;
  const secLeft = Math.ceil(rem - 1e-6);
  const main = $('#c-main'), sub = $('#c-sub'), arc = $('#arc');
  t.classList.toggle('rest', seg.type === 'rest');

  let label, mainHTML, mainText = null, word = false, subText = '', p = 0;
  if (seg.type === 'prep') {
    label = `1/${cfg.rounds} - Work`;
    mainText = String(Math.max(1, secLeft));
  } else {
    label = `${seg.round}/${cfg.rounds} - ${seg.type === 'work' ? 'Work' : 'Rest'}`;
    p = clamp((now - seg.start) / seg.dur, 0, 1);
    if (secLeft >= seg.dur) {            // first second of a phase shows the word
      word = true;
      mainText = seg.type === 'work' ? (seg.first ? 'GO' : 'WORK') : 'REST';
    } else {
      mainText = fmt(Math.max(0, secLeft));
    }
    if (seg.type === 'rest') subText = 'Long press to skip';
  }
  if ($('#phase-label').textContent !== label) $('#phase-label').textContent = label;
  if (main.textContent !== mainText || main.firstChild == null || main.firstChild.nodeType !== 3) main.textContent = mainText;
  main.classList.toggle('word', word);
  if (sub.textContent !== subText) sub.textContent = subText;
  arc.style.strokeDashoffset = (ARC_C * (1 - p)).toFixed(2);
  arc.style.opacity = p < .004 ? 0 : 1;
}

function renderIdle() {
  const t = $('#timer');
  t.classList.remove('rest', 'paused');
  $('#phase-label').textContent = `1/${cfg.rounds} - Work`;
  $('#c-main').innerHTML = PLAY_SVG;
  $('#c-main').classList.remove('word');
  $('#c-sub').textContent = 'tap to start';
  $('#arc').style.opacity = 0;
  $('#t-foot').textContent = `Total time ${fmt(totalTime(cfg))}`;
  syncMuteIcon();
}

function finishRun() {
  if (!run) return;
  run.state = 'done';
  clearInterval(run.interval); cancelAnimationFrame(run.raf);
  unlockScreen();
  // let the final fanfare ring out before the audio bus is cut
  cleanupTimer = setTimeout(() => { if (ctx && (!run || run.state === 'done')) ctx.suspend().catch(() => {}); }, 4500);
  $('#d-time').textContent = fmt(totalTime(cfg));
  $('#d-cfg').textContent = `${cfg.rounds} x ${cfg.work}/${cfg.rest} secs`;
  show('done');
  startConfetti();
}

function stopRun(cut) {
  if (!run) return;
  clearInterval(run.interval); cancelAnimationFrame(run.raf);
  run.state = 'done';
  if (cut && bus) { try { bus.disconnect(); } catch { /* */ } }
  if (ctx && cut) ctx.suspend().catch(() => {});
  unlockScreen();
  stopConfetti();
  run = null;
}

/* ---------- timer screen interactions ---------- */
(function bindRing() {
  const ring = $('#ring');
  let timer = 0, long = false;
  ring.addEventListener('pointerdown', () => {
    long = false;
    clearTimeout(timer);
    timer = setTimeout(() => { long = true; skipRest(); }, 650);
  });
  const end = (e) => {
    clearTimeout(timer);
    if (e.type === 'pointercancel' || long) return;
    if (!run) return;
    if (run.state === 'idle') beginRun(); else togglePause();
  };
  ring.addEventListener('pointerup', end);
  ring.addEventListener('pointercancel', end);
  ring.addEventListener('pointerleave', () => clearTimeout(timer));
  ring.addEventListener('contextmenu', e => e.preventDefault());
})();

function syncMuteIcon() {
  $('#ico-sound').hidden = settings.muted;
  $('#ico-muted').hidden = !settings.muted;
}

/* ---------- ticks around the ring ---------- */
(function buildTicks() {
  const g = $('#ticks');
  const ns = 'http://www.w3.org/2000/svg';
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const l = document.createElementNS(ns, 'line');
    const r1 = 110, r2 = i % 6 === 0 ? 118 : 115;
    l.setAttribute('x1', (120 + Math.sin(a) * r1).toFixed(2));
    l.setAttribute('y1', (120 - Math.cos(a) * r1).toFixed(2));
    l.setAttribute('x2', (120 + Math.sin(a) * r2).toFixed(2));
    l.setAttribute('y2', (120 - Math.cos(a) * r2).toFixed(2));
    g.appendChild(l);
  }
})();

/* =====================================================================
   Confetti
   ===================================================================== */
let confettiRaf = 0;
function stopConfetti() {
  cancelAnimationFrame(confettiRaf);
  const c = $('#confetti');
  c.getContext('2d').clearRect(0, 0, c.width, c.height);
}
function startConfetti() {
  stopConfetti();
  const c = $('#confetti');
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const colors = ['#13c18f', '#8dff00', '#d12fd6', '#ff8a1f', '#4aa8ff', '#ffd23f'];
  const cx = w / 2, cy = 54 + 6 + 50 + 52;
  const parts = Array.from({ length: 130 }, () => {
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 7;
    return { x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, r: 2 + Math.random() * 3, c: colors[(Math.random() * colors.length) | 0], life: 1 };
  });
  const t0 = performance.now();
  const frame = now => {
    const dt = (now - t0) / 1000;
    g.clearRect(0, 0, w, h);
    parts.forEach(p => {
      p.vx *= .985; p.vy = p.vy * .985 + .12;
      p.x += p.vx; p.y += p.vy;
      g.globalAlpha = clamp(1 - dt / 3.2, 0, 1);
      g.fillStyle = p.c;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
    });
    if (dt < 3.2) confettiRaf = requestAnimationFrame(frame); else g.clearRect(0, 0, w, h);
  };
  confettiRaf = requestAnimationFrame(frame);
}

/* =====================================================================
   Wiring
   ===================================================================== */
$('#v-rounds').onclick = openRoundsPicker;
$('#v-work').onclick = () => openTimePicker('work');
$('#v-rest').onclick = () => openTimePicker('rest');
$('#btn-presets').onclick = openPresets;
$('#btn-options').onclick = openOptions;

$('#btn-start').onclick = () => {
  // This tap is a user gesture: unlock audio + voice here so everything later is allowed.
  ensureAudio(); lockScreen();
  pushTimerState();
  prepareRun();
  show('timer');
};

$('#t-back').onclick = leaveTimer;
$('#d-back').onclick = leaveTimer;
$('#d-setup').onclick = leaveTimer;
$('#d-again').onclick = () => {
  ensureAudio(); lockScreen();
  stopConfetti();
  prepareRun();
  show('timer');
};

$('#t-mute').onclick = () => {
  settings.muted = !settings.muted; saveSettings(); applyVolume(); syncMuteIcon();
};
$('#t-theme').onclick = () => {
  settings.theme = (settings.theme + 1) % THEMES.length; saveSettings(); applyTheme();
};

// Prevent pinch / double-tap zoom on iOS
document.addEventListener('gesturestart', e => e.preventDefault());

document.addEventListener('pointerdown', () => { ensureAudio(); }, { once: true, capture: true });

applyTheme();
refreshSetup();
syncMuteIcon();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  // When a new version takes over, reload once (unless a workout is running) so it is used right away.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || (run && run.state !== 'done')) return;
    reloaded = true; location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}));
}

// tiny hook for automated testing
window.__tabata = { get run() { return run; }, cfg: () => cfg, buildTimeline, buildEvents };
})();
