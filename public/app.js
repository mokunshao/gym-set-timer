(() => {
  'use strict';

  const STORAGE_KEY = 'gymSetTimer.v1';
  const DEFAULT_REST = 90;        // 默认组间休息（秒）
  const SKIP_GUARD_MS = 600;      // 休息刚开始时忽略"跳过"，防止双击"完成"直接跳过休息
  const READY_GUARD_MS = 500;     // 刚进入准备状态时忽略"完成"，防止连点误完成下一组
  const TICK_MS = 250;

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const el = {
    plan: $('screen-plan'), workout: $('screen-workout'), done: $('screen-done'),
    list: $('exercise-list'), bulkPanel: $('bulk-panel'), bulkInput: $('bulk-input'), start: $('btn-start'),
    exName: $('w-ex-name'), exSub: $('w-ex-sub'), noteWrap: $('w-note-wrap'), note: $('w-note'), elapsed: $('w-elapsed'),
    dots: $('w-dots'), viewReady: $('view-ready'), viewRest: $('view-rest'),
    set: $('w-set'), setsTotal: $('w-sets-total'), reps: $('w-reps'),
    timer: $('w-timer'), bar: $('w-bar'), next: $('w-next'),
    complete: $('btn-complete'), skipRest: $('btn-skip-rest'), plus15: $('btn-plus15'), plus30: $('btn-plus30'),
    undo: $('btn-undo'), skipEx: $('btn-skip-ex'), finish: $('btn-finish'),
    doneStats: $('done-stats'), doneList: $('done-list'), again: $('btn-again'), edit: $('btn-edit'),
    tplModal: $('tpl-modal'), tplName: $('tpl-name'), tplList: $('tpl-list'), tplEmpty: $('tpl-empty'),
    toast: $('toast'),
  };

  // ---------- 工具 ----------
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clampInt = (v, min, max, fallback) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const pad = (n) => String(n).padStart(2, '0');
  const fmtClock = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${pad(s % 60)}`;
  };
  const fmtElapsed = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const exLabel = (ex) => ex.name || '未命名动作';
  const exSpec = (ex) => `${ex.sets} 组 × ${ex.reps} 个`;

  // ---------- 数据 ----------
  // exercise: { id, name, sets, reps, restSec, note }
  function normalizeExercise(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const sets = clampInt(raw.sets, 1, 50, null);
    const reps = clampInt(raw.reps, 1, 999, null);
    if (sets === null || reps === null) return null;
    return {
      id: raw.id || uid(),
      name: String(raw.name || '').trim(),
      sets, reps,
      restSec: clampInt(raw.restSec, 0, 1800, DEFAULT_REST),
      note: String(raw.note || '').trim(),
    };
  }

  const SAMPLE_PLAN = [
    { name: '杠铃深蹲', sets: 4, reps: 8 },
    { name: '腿举', sets: 5, reps: 8, note: '5秒离心' },
    { name: '史密斯深蹲', sets: 4, reps: 8 },
    { name: '腿屈伸', sets: 4, reps: 12 },
    { name: '哑铃直腿硬拉', sets: 4, reps: 8 },
    { name: '器械腿弯举', sets: 5, reps: 8 },
  ];

  // session: { exIdx, setIdx, phase: 'ready'|'rest'|'done', restEndAt, restMs, restStartedAt,
  //            readySince, startedAt, finishedAt, doneCount, history: [{t:'set'|'skip', ex, set}] }
  const state = { plan: [], templates: [], session: null };

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        state.plan = (Array.isArray(saved.plan) ? saved.plan : []).map(normalizeExercise).filter(Boolean);
        state.templates = (Array.isArray(saved.templates) ? saved.templates : [])
          .map((t) => ({
            id: t && t.id || uid(),
            name: String((t && t.name) || '未命名'),
            plan: (t && Array.isArray(t.plan) ? t.plan : []).map(normalizeExercise).filter(Boolean),
          }))
          .filter((t) => t.plan.length);
        const s = saved.session;
        if (s && typeof s === 'object' && Array.isArray(s.history)) state.session = s;
      }
    } catch (e) {
      console.warn('读取本地数据失败', e);
    }
    if (!state.plan.length) state.plan = SAMPLE_PLAN.map(normalizeExercise);
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('保存失败', e);
    }
  }

  // ---------- 页面切换 ----------
  function show(name) {
    el.plan.classList.toggle('hidden', name !== 'plan');
    el.workout.classList.toggle('hidden', name !== 'workout');
    el.done.classList.toggle('hidden', name !== 'done');
    document.body.dataset.screen = name;
    window.scrollTo(0, 0);
  }

  function commit() {
    const s = state.session;
    if (s && s.phase === 'done') renderDone();
    else if (s) renderWorkout();
    save();
  }

  // ---------- Toast ----------
  let toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2200);
  }

  // ---------- 计划页 ----------
  const NUM_LIMITS = { sets: [1, 50], reps: [1, 999], restSec: [0, 1800] };

  function renderPlan() {
    const n = state.plan.length;
    el.list.innerHTML = state.plan.map((ex, i) => `
      <li class="ex-item" data-id="${ex.id}">
        <div class="ex-row">
          <span class="ex-idx">${i + 1}</span>
          <input class="ex-name" data-field="name" type="text" placeholder="动作名称（可选）"
                 value="${esc(ex.name)}" list="exercise-names" autocomplete="off">
          <div class="ex-ops">
            <button class="icon" data-act="up" aria-label="上移" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button class="icon" data-act="down" aria-label="下移" ${i === n - 1 ? 'disabled' : ''}>↓</button>
            <button class="icon danger" data-act="del" aria-label="删除">✕</button>
          </div>
        </div>
        <div class="ex-row nums">
          <label>组数<input data-field="sets" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="50" value="${ex.sets}"></label>
          <label>每组<input data-field="reps" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="999" value="${ex.reps}">个</label>
          <label>休息<input data-field="restSec" type="number" inputmode="numeric" pattern="[0-9]*" min="0" max="1800" step="5" value="${ex.restSec}">秒</label>
        </div>
        <input class="ex-note" data-field="note" type="text" placeholder="备注（可选，如：5秒离心）" value="${esc(ex.note)}">
      </li>`).join('');
    el.start.textContent = n ? `开始训练 · ${n} 个动作` : '开始训练';
    el.start.disabled = n === 0;
  }

  function findExercise(target) {
    const li = target.closest('.ex-item');
    return li ? state.plan.find((e) => e.id === li.dataset.id) : null;
  }

  function normalizePlanInPlace() {
    state.plan.forEach((ex) => {
      ex.sets = clampInt(ex.sets, 1, 50, 1);
      ex.reps = clampInt(ex.reps, 1, 999, 1);
      ex.restSec = clampInt(ex.restSec, 0, 1800, DEFAULT_REST);
      ex.name = String(ex.name || '').trim();
      ex.note = String(ex.note || '').trim();
    });
  }

  function addExercise() {
    const last = state.plan[state.plan.length - 1];
    state.plan.push(normalizeExercise({
      name: '', sets: 4, reps: 8,
      restSec: last ? last.restSec : DEFAULT_REST, note: '',
    }));
    renderPlan();
    save();
    const items = el.list.querySelectorAll('.ex-item');
    const li = items[items.length - 1];
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const input = li.querySelector('.ex-name');
    // 延迟聚焦，避免滚动被打断
    setTimeout(() => input.focus({ preventScroll: true }), 250);
  }

  // 批量导入：每行 "名称 + 组数x个数"，可带 "/休息秒数"
  function parseLine(line) {
    const m = line.trim().match(/^(.*?)\s*(\d+)\s*[xX×*＊]\s*(\d+)(?:\s*[/／]\s*(\d{1,3}))?\s*(.*)$/);
    if (!m) return null;
    const name = m[1].replace(/^[\s\-–—•·・\d.、）)]+/, '').trim();
    const note = m[5].replace(/^[rR][mM]\s*/, '').replace(/^[,，:：;；\-—]+/, '').trim();
    return normalizeExercise({ name, sets: m[2], reps: m[3], restSec: m[4] ?? DEFAULT_REST, note });
  }

  function applyBulk() {
    const lines = el.bulkInput.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = lines.map(parseLine).filter(Boolean);
    if (!parsed.length) return toast('没有识别到动作，请检查格式');
    state.plan = parsed;
    el.bulkInput.value = '';
    el.bulkPanel.classList.add('hidden');
    renderPlan();
    save();
    const skipped = lines.length - parsed.length;
    toast(`已导入 ${parsed.length} 个动作${skipped ? `，跳过 ${skipped} 行` : ''}`);
  }

  // ---------- 模板 ----------
  function renderTemplates() {
    el.tplEmpty.classList.toggle('hidden', state.templates.length > 0);
    el.tplList.innerHTML = state.templates.map((t) => `
      <div class="tpl-row" data-id="${t.id}">
        <div class="tpl-info">
          <div class="tpl-name">${esc(t.name)}</div>
          <div class="tpl-meta">${t.plan.length} 个动作</div>
        </div>
        <button class="secondary sm" data-act="load">载入</button>
        <button class="icon danger" data-act="del" aria-label="删除">✕</button>
      </div>`).join('');
  }

  function saveTemplate() {
    normalizePlanInPlace();
    if (!state.plan.length) return toast('当前计划是空的');
    const name = el.tplName.value.trim() || `训练 ${state.templates.length + 1}`;
    const existing = state.templates.find((t) => t.name === name);
    const tpl = { id: existing ? existing.id : uid(), name, plan: state.plan.map((e) => ({ ...e })) };
    if (existing) Object.assign(existing, tpl);
    else state.templates.unshift(tpl);
    el.tplName.value = '';
    renderTemplates();
    save();
    toast(existing ? `已更新模板「${name}」` : `已保存模板「${name}」`);
  }

  function loadTemplate(id) {
    const t = state.templates.find((x) => x.id === id);
    if (!t) return;
    state.plan = t.plan.map((e) => ({ ...e, id: uid() }));
    renderPlan();
    save();
    closeTemplates();
    toast(`已载入「${t.name}」`);
  }

  function openTemplates() { el.tplModal.classList.remove('hidden'); }
  function closeTemplates() { el.tplModal.classList.add('hidden'); }

  // ---------- 训练流程 ----------
  const currentExercise = () => state.plan[state.session.exIdx];

  function startWorkout() {
    normalizePlanInPlace();
    if (!state.plan.length) return toast('请先添加动作');
    unlockAudio();
    state.session = {
      exIdx: 0, setIdx: 0, phase: 'ready',
      restEndAt: null, restMs: 0, restStartedAt: null,
      readySince: Date.now(),
      startedAt: Date.now(), finishedAt: null,
      doneCount: 0, history: [],
    };
    show('workout');
    requestWakeLock();
    commit();
  }

  function completeSet() {
    const s = state.session;
    if (!s || s.phase !== 'ready') return;
    if (Date.now() - s.readySince < READY_GUARD_MS) return;
    s.history.push({ t: 'set', ex: s.exIdx, set: s.setIdx });
    s.setIdx += 1;
    s.doneCount += 1;
    const ex = currentExercise();
    if (s.setIdx >= ex.sets && s.exIdx >= state.plan.length - 1) return finish();
    startRest();
  }

  function startRest() {
    const s = state.session;
    const ex = currentExercise();
    if (ex.restSec > 0) {
      s.phase = 'rest';
      s.restMs = ex.restSec * 1000;
      s.restStartedAt = Date.now();
      s.restEndAt = s.restStartedAt + s.restMs;
    } else {
      advance();
    }
  }

  function advance() {
    const s = state.session;
    s.restEndAt = null;
    if (s.setIdx >= currentExercise().sets) {
      s.exIdx += 1;
      s.setIdx = 0;
    }
    s.readySince = Date.now();
    if (s.exIdx >= state.plan.length) return finish();
    s.phase = 'ready';
  }

  function skipRest() {
    const s = state.session;
    if (!s || s.phase !== 'rest') return;
    if (Date.now() - s.restStartedAt < SKIP_GUARD_MS) return;
    advance();
  }

  function addRest(sec) {
    const s = state.session;
    if (!s || s.phase !== 'rest') return;
    s.restEndAt += sec * 1000;
    s.restMs = Math.max(s.restMs, s.restEndAt - s.restStartedAt);
    renderRest(s.restEndAt - Date.now());
    save();
  }

  function skipExercise() {
    const s = state.session;
    if (!s || s.phase !== 'ready') return;
    const didAny = s.setIdx > 0;
    s.history.push({ t: 'skip', ex: s.exIdx, set: s.setIdx });
    s.setIdx = currentExercise().sets;
    if (s.exIdx >= state.plan.length - 1) return finish();
    if (didAny) return startRest();
    advance();
  }

  function undo() {
    const s = state.session;
    if (!s || s.phase === 'done') return;
    const last = s.history.pop();
    if (!last) return;
    s.phase = 'ready';
    s.restEndAt = null;
    s.readySince = Date.now();
    s.exIdx = last.ex;
    s.setIdx = last.set;
    if (last.t === 'set') s.doneCount -= 1;
  }

  function finish() {
    const s = state.session;
    s.phase = 'done';
    s.restEndAt = null;
    s.finishedAt = Date.now();
    releaseWakeLock();
  }

  function summarize() {
    const s = state.session;
    const rows = state.plan.map((ex) => ({ name: exLabel(ex), sets: ex.sets, done: 0, skipped: false }));
    s.history.forEach((h) => {
      if (h.t === 'set') rows[h.ex].done += 1;
      else if (h.t === 'skip') rows[h.ex].skipped = true;
    });
    return rows;
  }

  // ---------- 训练页渲染 ----------
  function renderWorkout() {
    const s = state.session;
    const ex = currentExercise();
    const isRest = s.phase === 'rest';
    document.body.dataset.phase = isRest ? 'rest' : 'ready';

    el.exName.textContent = exLabel(ex);
    el.exSub.textContent = `动作 ${s.exIdx + 1}/${state.plan.length} · ${exSpec(ex)}`;
    el.note.textContent = ex.note;
    el.noteWrap.classList.toggle('hidden', !ex.note);

    let dots = '';
    for (let i = 0; i < ex.sets; i++) {
      dots += `<span class="dot ${i < s.setIdx ? 'done' : i === s.setIdx ? 'current' : ''}"></span>`;
    }
    el.dots.innerHTML = dots;

    el.viewReady.classList.toggle('hidden', isRest);
    el.viewRest.classList.toggle('hidden', !isRest);
    el.complete.classList.toggle('hidden', isRest);
    el.skipRest.classList.toggle('hidden', !isRest);
    document.getElementById('rest-extra').classList.toggle('hidden', !isRest);
    document.getElementById('ready-extra').classList.toggle('hidden', isRest);

    if (!isRest) {
      el.set.textContent = s.setIdx + 1;
      el.setsTotal.textContent = `共 ${ex.sets} 组`;
      el.reps.textContent = ex.reps;
      el.complete.textContent = `✓ 完成第 ${s.setIdx + 1} 组`;
      el.undo.disabled = s.history.length === 0;
    } else {
      const lastSet = s.setIdx >= ex.sets;
      if (lastSet) {
        const next = state.plan[s.exIdx + 1];
        el.next.textContent = `下一个动作：${exLabel(next)} · ${exSpec(next)}`;
      } else {
        el.next.textContent = `下一组：第 ${s.setIdx + 1} 组 · ${ex.reps} 个`;
      }
      renderRest(s.restEndAt - Date.now());
    }
    el.elapsed.textContent = fmtElapsed(Date.now() - s.startedAt);
  }

  function renderRest(remain) {
    const s = state.session;
    el.timer.textContent = fmtClock(remain);
    el.timer.classList.toggle('urgent', remain > 0 && remain <= 5000);
    el.bar.style.width = `${s.restMs > 0 ? Math.max(0, Math.min(100, (remain / s.restMs) * 100)) : 0}%`;
  }

  function renderDone() {
    const s = state.session;
    document.body.dataset.phase = 'ready';
    el.doneStats.textContent = `总用时 ${fmtElapsed((s.finishedAt || Date.now()) - s.startedAt)} · 完成 ${s.doneCount} 组`;
    el.doneList.innerHTML = summarize().map((r) => {
      const cls = r.done === r.sets ? 'ok' : 'skip';
      const tail = r.done < r.sets && r.skipped ? ' · 跳过' : '';
      return `<div class="li"><span>${esc(r.name)}</span><span class="${cls}">${r.done}/${r.sets}${tail}</span></div>`;
    }).join('');
    show('done');
  }

  // ---------- 计时循环 ----------
  // 基于 restEndAt 时间戳计算剩余，切后台 / 锁屏 / 刷新后仍然准确
  function tick() {
    const s = state.session;
    if (!s || document.body.dataset.screen !== 'workout') return;
    el.elapsed.textContent = fmtElapsed(Date.now() - s.startedAt);
    if (s.phase !== 'rest') return;
    const remain = s.restEndAt - Date.now();
    if (remain <= 0) {
      cue();
      advance();
      commit();
    } else {
      renderRest(remain);
    }
  }

  // ---------- 提示：响铃 + 震动 + 闪屏 ----------
  let audioCtx = null;

  function unlockAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* 不支持音频时静默 */ }
  }

  function beep() {
    if (!audioCtx || audioCtx.state !== 'running') return;
    const t0 = audioCtx.currentTime;
    [[0, 880], [0.22, 880], [0.44, 1174]].forEach(([offset, freq]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(0.5, t0 + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.2);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.22);
    });
  }

  function flash() {
    document.body.classList.remove('flash');
    void document.body.offsetWidth;
    document.body.classList.add('flash');
    setTimeout(() => document.body.classList.remove('flash'), 1200);
  }

  function cue() {
    beep();
    try { navigator.vibrate && navigator.vibrate([200, 100, 200, 100, 400]); } catch (e) { /* ignore */ }
    flash();
  }

  // ---------- 屏幕常亮 ----------
  let wakeLock = null;

  async function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) { /* 用户/系统拒绝时忽略 */ }
  }

  function releaseWakeLock() {
    try { wakeLock && wakeLock.release(); } catch (e) { /* ignore */ }
    wakeLock = null;
  }

  // ---------- 恢复 ----------
  function restore() {
    const s = state.session;
    const valid = s && s.exIdx >= 0 && s.exIdx < state.plan.length && s.phase !== 'done';
    if (!valid) {
      state.session = null;
      save();
      return show('plan');
    }
    show('workout');
    renderWorkout();
    toast('已恢复上次训练进度');
  }

  // ---------- Service Worker ----------
  function registerSW() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  // ---------- 事件绑定 ----------
  function bind() {
    // 计划列表：输入时只更新数据不重绘，避免打断输入
    el.list.addEventListener('input', (e) => {
      const ex = findExercise(e.target);
      const f = e.target.dataset.field;
      if (!ex || !f) return;
      if (f === 'name' || f === 'note') ex[f] = e.target.value;
      else {
        const n = parseInt(e.target.value, 10);
        if (Number.isFinite(n)) ex[f] = n;
      }
      save();
    });
    el.list.addEventListener('change', (e) => {
      const ex = findExercise(e.target);
      const f = e.target.dataset.field;
      if (!ex || !f) return;
      if (f === 'name' || f === 'note') ex[f] = e.target.value.trim();
      else {
        const [min, max] = NUM_LIMITS[f];
        ex[f] = clampInt(e.target.value, min, max, f === 'restSec' ? DEFAULT_REST : 1);
        e.target.value = ex[f];
      }
      save();
    });
    el.list.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const li = btn.closest('.ex-item');
      const i = state.plan.findIndex((x) => x.id === li.dataset.id);
      if (i < 0) return;
      const act = btn.dataset.act;
      if (act === 'del') state.plan.splice(i, 1);
      else if (act === 'up' && i > 0) [state.plan[i - 1], state.plan[i]] = [state.plan[i], state.plan[i - 1]];
      else if (act === 'down' && i < state.plan.length - 1) [state.plan[i + 1], state.plan[i]] = [state.plan[i], state.plan[i + 1]];
      else return;
      renderPlan();
      save();
    });

    $('btn-add').addEventListener('click', addExercise);
    $('btn-bulk').addEventListener('click', () => {
      const willOpen = el.bulkPanel.classList.contains('hidden');
      el.bulkPanel.classList.toggle('hidden');
      if (willOpen) { el.bulkPanel.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => el.bulkInput.focus({ preventScroll: true }), 250); }
    });
    $('btn-bulk-cancel').addEventListener('click', () => el.bulkPanel.classList.add('hidden'));
    $('btn-bulk-apply').addEventListener('click', applyBulk);
    el.start.addEventListener('click', startWorkout);

    // 训练页
    el.complete.addEventListener('click', () => { completeSet(); commit(); });
    el.skipRest.addEventListener('click', () => { skipRest(); commit(); });
    el.plus15.addEventListener('click', () => addRest(15));
    el.plus30.addEventListener('click', () => addRest(30));
    el.undo.addEventListener('click', () => { undo(); commit(); });
    el.skipEx.addEventListener('click', () => {
      if (confirm(`跳过「${exLabel(currentExercise())}」剩余的组？`)) { skipExercise(); commit(); }
    });
    el.finish.addEventListener('click', () => {
      if (confirm('提前结束本次训练？')) { finish(); commit(); }
    });

    // 完成页
    el.again.addEventListener('click', startWorkout);
    el.edit.addEventListener('click', () => { state.session = null; releaseWakeLock(); save(); renderPlan(); show('plan'); });

    // 模板
    $('btn-templates').addEventListener('click', openTemplates);
    $('btn-tpl-close').addEventListener('click', closeTemplates);
    el.tplModal.addEventListener('click', (e) => { if (e.target === el.tplModal) closeTemplates(); });
    $('btn-tpl-save').addEventListener('click', saveTemplate);
    el.tplName.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveTemplate(); });
    el.tplList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.closest('.tpl-row').dataset.id;
      if (btn.dataset.act === 'load') loadTemplate(id);
      else {
        const t = state.templates.find((x) => x.id === id);
        if (t && confirm(`删除模板「${t.name}」？`)) {
          state.templates = state.templates.filter((x) => x.id !== id);
          renderTemplates();
          save();
        }
      }
    });

    // 回到前台：立即校准计时，并重新申请常亮
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      tick();
      if (document.body.dataset.screen === 'workout' && state.session && state.session.phase !== 'done') requestWakeLock();
    });
    window.addEventListener('pageshow', tick);

    // 键盘：空格 = 完成 / 跳过休息，Z = 撤销
    document.addEventListener('keydown', (e) => {
      if (document.body.dataset.screen !== 'workout' || !state.session) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (state.session.phase === 'rest') { skipRest(); } else { completeSet(); }
        commit();
      } else if (e.key === 'z' || e.key === 'Z') {
        undo(); commit();
      }
    });
  }

  // ---------- 启动 ----------
  load();
  bind();
  renderPlan();
  renderTemplates();
  restore();
  setInterval(tick, TICK_MS);
  registerSW();
})();
