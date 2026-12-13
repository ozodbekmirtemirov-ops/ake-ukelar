// Schedule — 24 hours planning
import * as store from '../store.js';
import * as api from '../api.js';
import { h, toast, sheet, confirmDialog, emptyState, avatar, CATEGORIES, STATUSES } from '../ui.js';
import { icon } from '../icons.js';
import * as T from '../time.js';

injectStyles();

const STATUS_ORDER = ['planned', 'in_progress', 'done', 'missed', 'cancelled'];

export async function mount(root, params = {}) {
  const { state } = store;
  const unsubs = [];
  let date = readDateParam(params) || T.todayIn(store.tz());
  let tasks = new Map();      // hour -> row
  let checkins = [];          // rows for this date
  let plan = null;
  let loading = true;
  let scrolledFor = null;
  const cardEls = new Map();  // hour -> element

  const header = h('div', { class: 'sc-header' });
  const list = h('div', { class: 'sc-list' });
  root.classList.add('sc-page');
  root.append(header, list);

  if (!state.trip) {
    root.replaceChildren(h('div', { class: 'sc-pad' }, emptyState({
      icon: 'calendar', title: 'Нет активной поездки',
      text: 'Сначала укажите даты приезда и отъезда в настройках.',
      action: h('a', { class: 'btn btn-primary', href: '#/settings' }, 'Открыть настройки'),
    })));
    const u = store.on('trip', () => { location.hash = '#/schedule'; });
    return () => u();
  }

  async function load() {
    loading = true;
    renderList();
    const trip = state.trip;
    try {
      const [rows, ch, p] = await Promise.all([
        api.getTasks(trip.id, date),
        api.getCheckins(trip.id, date).catch(() => []),
        api.getDailyPlan(trip.id, date).catch(() => null),
      ]);
      tasks = new Map((rows || []).map(r => [r.hour, r]));
      checkins = ch || [];
      plan = p;
    } catch (e) {
      toast(e.message || 'Не удалось загрузить расписание', { type: 'error' });
    }
    loading = false;
    renderHeader();
    renderList();
  }

  // ---------- header ----------
  function renderHeader() {
    const tz = store.tz();
    const today = T.todayIn(tz);
    const tomorrow = T.addDays(today, 1);
    let days = [];
    try { days = T.tripDays(state.trip) || []; } catch { days = []; }

    const seg = h('div', { class: 'seg sc-seg' },
      segBtn('Сегодня', today), segBtn('Завтра', tomorrow),
      h('label', { class: 'sc-datepick' + (date !== today && date !== tomorrow ? ' is-active' : '') },
        icon('calendar', 18),
        h('input', { type: 'date', value: date, 'aria-label': 'Выбрать дату', onChange: (e) => e.target.value && go(e.target.value) })),
    );

    const chips = days.length ? h('div', { class: 'sc-days' }, days.map((d, i) => h('button', {
      class: 'sc-day' + (d === date ? ' is-active' : '') + (d === today ? ' is-today' : ''),
      onClick: () => go(d),
    }, h('span', { class: 'sc-day-n' }, `День ${i + 1}`), h('span', { class: 'sc-day-d' }, T.formatDateRu(d))))) : null;

    const planned = [...tasks.values()].filter(t => t.title).length;
    const done = [...tasks.values()].filter(t => t.status === 'done').length;
    const unplanned = 24 - planned;

    const titleInput = h('input', {
      class: 'sc-plan-title', value: plan?.title || '', placeholder: 'Название дня (например, «День в горах»)',
      maxlength: 80,
      onChange: async (e) => {
        const v = e.target.value.trim();
        try { plan = await api.setDailyPlanTitle(state.trip.id, date, v) || { ...plan, title: v }; toast('Название дня сохранено', { type: 'success', timeout: 1500 }); }
        catch (err) { toast(err.message || 'Ошибка сохранения', { type: 'error' }); e.target.value = plan?.title || ''; }
      },
      onKeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });

    header.replaceChildren(
      h('div', { class: 'sc-top' },
        h('div', null,
          h('h1', { class: 'sc-h1' }, 'Расписание'),
          h('div', { class: 'muted' }, `${T.formatDateRu(date)}, ${T.weekdayRu(date)}`)),
        h('div', { class: 'sc-badge glass' }, h('b', null, `${done}/${planned}`), h('span', null, 'выполнено'))),
      seg, chips, titleInput,
      h('div', { class: 'sc-summary' },
        h('span', { class: 'chip', style: { '--chip': '#34c759' } }, `Запланировано: ${planned}`),
        h('span', { class: 'chip', style: { '--chip': unplanned > 8 ? '#ff9f0a' : '#8e8e93' } }, `Не запланировано: ${unplanned} ч`)),
    );
  }

  function segBtn(label, d) {
    return h('button', { class: 'sc-segbtn' + (date === d ? ' is-active' : ''), onClick: () => go(d) }, label);
  }

  function go(d) {
    if (d === date) return;
    date = d;
    scrolledFor = null;
    const base = '#/schedule?date=' + d;
    if (location.hash !== base) history.replaceState(null, '', base);
    load();
  }

  // ---------- list ----------
  function renderList() {
    cardEls.clear();
    if (loading && !tasks.size) {
      list.replaceChildren(...Array.from({ length: 6 }, () => h('div', { class: 'sc-card sc-skel glass' })));
      return;
    }
    const nodes = [];
    for (let hr = 0; hr < 24; hr++) {
      const el = renderCard(hr);
      cardEls.set(hr, el);
      nodes.push(el);
    }
    list.replaceChildren(...nodes);
    autoScroll();
  }

  function timeState(hr) {
    const now = T.nowParts(store.tz());
    if (date < now.date) return 'past';
    if (date > now.date) return 'future';
    if (hr < now.hour) return 'past';
    if (hr === now.hour) return 'now';
    return 'future';
  }

  function renderCard(hr) {
    const t = tasks.get(hr);
    const ts = timeState(hr);
    const time = h('div', { class: 'sc-time' }, `${pad(hr)}:00`, ts === 'now' ? h('span', { class: 'sc-now-dot' }) : null);
    const cls = 'sc-card glass sc-' + ts;

    if (!t || !t.title) {
      return h('div', { class: cls + ' sc-empty', 'data-hour': hr },
        time,
        h('button', { class: 'sc-empty-btn', onClick: () => openEditor(hr) },
          h('span', { class: 'muted' }, 'Этот час ещё не запланирован'),
          h('span', { class: 'sc-add' }, icon('plus', 18))),
        ts === 'past' ? checkinBlock(hr) : null);
    }

    const st = STATUSES[t.status] || STATUSES.planned;
    const cat = CATEGORIES[t.category] || CATEGORIES.other;
    const who = t.updated_by || t.created_by;
    const quick = (t.status !== 'done' && t.status !== 'cancelled') ? h('div', { class: 'sc-quick' },
      h('button', { class: 'sc-qbtn ok', onClick: (e) => { e.stopPropagation(); quickStatus(t, 'done'); } }, icon('check', 16), 'Выполнено'),
      t.status !== 'missed' ? h('button', { class: 'sc-qbtn bad', onClick: (e) => { e.stopPropagation(); askReason(t); } }, icon('x', 16), 'Не выполнено') : null,
      (t.status === 'planned' && ts !== 'past') ? h('button', { class: 'sc-qbtn', onClick: (e) => { e.stopPropagation(); quickStatus(t, 'in_progress'); } }, icon('play', 16), 'Начать') : null,
    ) : null;

    return h('div', { class: cls + ' sc-filled sc-st-' + t.status, 'data-hour': hr, style: { '--cat': cat?.color || 'var(--accent)' } },
      time,
      h('button', { class: 'sc-main', onClick: () => openEditor(hr) },
        h('div', { class: 'sc-title' }, t.title),
        t.description ? h('div', { class: 'sc-desc muted' }, t.description) : null,
        h('div', { class: 'sc-meta' },
          cat ? h('span', { class: 'chip', style: { '--chip': cat.color } }, cat.label) : null,
          h('span', { class: 'chip sc-status', style: { '--chip': st.color } }, st.label),
          t.skip_reason ? h('span', { class: 'sc-reason muted' }, `Причина: ${t.skip_reason}`) : null),
        who ? h('div', { class: 'sc-who' }, avatar(who, 20), h('span', { class: 'muted' }, `изменил(а): ${store.memberName(who)}`)) : null),
      quick,
      ts === 'past' ? checkinBlock(hr) : null);
  }

  function checkinBlock(hr) {
    const mine = checkins.find(c => c.hour === hr && c.user_id === state.user?.id);
    const others = checkins.filter(c => c.hour === hr && c.user_id !== state.user?.id && c.note);
    return h('div', { class: 'sc-checkin' },
      mine
        ? h('button', { class: 'sc-ci-done', onClick: () => openCheckin(hr, mine) },
            icon(mine.wasted ? 'alert-triangle' : 'check-circle', 16),
            h('span', null, mine.note ? `Ты: ${mine.note}` : (mine.wasted ? 'Отмечено как потерянное время' : 'Час отмечен')))
        : h('button', { class: 'sc-ci-ask', onClick: () => openCheckin(hr, null) }, icon('message-circle', 16), 'Чем ты занимался в этот час?'),
      others.map(c => h('div', { class: 'sc-ci-other muted' }, avatar(c.user_id, 18), `${store.memberName(c.user_id)}: ${c.note}`)));
  }

  function autoScroll() {
    if (scrolledFor === date) return;
    const now = T.nowParts(store.tz());
    let target = null;
    if (date === now.date) target = cardEls.get(now.hour);
    else target = cardEls.get(8);
    scrolledFor = date;
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  function replaceCard(hr, flash) {
    const old = cardEls.get(hr);
    const el = renderCard(hr);
    cardEls.set(hr, el);
    if (old && old.parentNode) old.replaceWith(el);
    if (flash) { el.classList.add('sc-flash'); setTimeout(() => el.classList.remove('sc-flash'), 1600); }
  }

  // ---------- mutations ----------
  async function quickStatus(t, status, reason) {
    const prev = { ...t };
    const next = { ...t, status, skip_reason: reason ?? (status === 'missed' || status === 'cancelled' ? t.skip_reason : null), updated_by: state.user?.id };
    tasks.set(t.hour, next);
    replaceCard(t.hour); renderHeader();
    try {
      const row = await api.setTaskStatus(t.id, status, next.skip_reason || null);
      if (row && row.id) { tasks.set(t.hour, row); replaceCard(t.hour); }
      if (status === 'done') toast('Отлично! Час прожит не зря', { type: 'success', timeout: 1500 });
      api.notify('schedule_change', `${myName()} отметил(а) ${pad(t.hour)}:00 — «${t.title}»: ${STATUSES[status]?.label || status}`);
    } catch (e) {
      tasks.set(t.hour, prev); replaceCard(t.hour); renderHeader();
      toast(e.message || 'Не удалось обновить статус', { type: 'error' });
    }
  }

  function askReason(t) {
    const input = h('textarea', { class: 'textarea', rows: 3, placeholder: 'Например: задержались в дороге, перенесли на вечер…' });
    let s;
    const content = h('div', { class: 'sc-form' },
      h('p', { class: 'muted' }, `${pad(t.hour)}:00 — ${t.title}`),
      input,
      h('button', { class: 'btn btn-primary sc-full', onClick: () => { s.close(); quickStatus(t, 'missed', input.value.trim() || null); } }, 'Сохранить'),
      h('button', { class: 'btn btn-ghost sc-full', onClick: () => { s.close(); quickStatus(t, 'missed', null); } }, 'Без причины'));
    s = sheet({ title: 'Почему не получилось?', content });
    setTimeout(() => input.focus(), 250);
  }

  function openEditor(hr) {
    const existing = tasks.get(hr);
    const draft = {
      title: existing?.title || '', description: existing?.description || '',
      category: existing?.category || 'other', status: existing?.status || 'planned',
      skip_reason: existing?.skip_reason || '',
    };
    const titleIn = h('input', { class: 'input', value: draft.title, placeholder: 'Что делаем в этот час?', maxlength: 120 });
    const descIn = h('textarea', { class: 'textarea', rows: 3, placeholder: 'Описание, адрес, детали' }, draft.description);
    const reasonIn = h('input', { class: 'input', value: draft.skip_reason, placeholder: 'Причина (необязательно)' });
    const reasonWrap = h('div', { class: 'sc-reason-wrap' }, h('div', { class: 'sc-label' }, 'Причина пропуска'), reasonIn);

    const catGrid = h('div', { class: 'sc-cats' });
    const renderCats = () => catGrid.replaceChildren(...Object.entries(CATEGORIES).map(([k, c]) => h('button', {
      type: 'button', class: 'sc-cat' + (draft.category === k ? ' is-active' : ''), style: { '--chip': c.color },
      onClick: () => { draft.category = k; renderCats(); },
    }, c.label)));
    renderCats();

    const stSeg = h('div', { class: 'sc-stseg' });
    const renderSt = () => {
      stSeg.replaceChildren(...STATUS_ORDER.map(k => h('button', {
        type: 'button', class: 'sc-stbtn' + (draft.status === k ? ' is-active' : ''), style: { '--chip': STATUSES[k]?.color },
        onClick: () => { draft.status = k; renderSt(); },
      }, STATUSES[k]?.label || k)));
      reasonWrap.style.display = (draft.status === 'missed' || draft.status === 'cancelled') ? '' : 'none';
    };
    renderSt();

    let s;
    const saveBtn = h('button', { class: 'btn btn-primary sc-full', onClick: save }, icon('check', 18), 'Сохранить');
    const delBtn = existing?.id ? h('button', { class: 'btn btn-ghost sc-full sc-danger', onClick: del }, icon('trash-2', 18), 'Удалить задачу') : null;

    async function save() {
      const title = titleIn.value.trim();
      if (!title) { toast('Введите название задачи', { type: 'error' }); titleIn.focus(); return; }
      const payload = {
        trip_id: state.trip.id, date, hour: hr, title,
        description: descIn.value.trim() || null, category: draft.category, status: draft.status,
      };
      const reason = (draft.status === 'missed' || draft.status === 'cancelled') ? (reasonIn.value.trim() || null) : null;
      const prev = existing ? { ...existing } : null;
      tasks.set(hr, { ...(existing || {}), ...payload, skip_reason: reason, updated_by: state.user?.id, created_by: existing?.created_by || state.user?.id });
      replaceCard(hr); renderHeader();
      saveBtn.disabled = true;
      s.close();
      try {
        let row = await api.upsertTask(payload);
        if (row && reason !== (row.skip_reason ?? null)) row = (await api.setTaskStatus(row.id, row.status, reason)) || { ...row, skip_reason: reason };
        if (row) tasks.set(hr, row);
        replaceCard(hr); renderHeader();
        toast(existing ? 'Задача обновлена' : 'Задача добавлена', { type: 'success', timeout: 1500 });
        api.notify('schedule_change', `${myName()} ${existing ? 'изменил(а)' : 'запланировал(а)'} ${formatShort(date)}, ${pad(hr)}:00 — «${title}»`);
      } catch (e) {
        if (prev) tasks.set(hr, prev); else tasks.delete(hr);
        replaceCard(hr); renderHeader();
        toast(e.message || 'Не удалось сохранить', { type: 'error' });
      }
    }

    async function del() {
      const ok = await confirmDialog({ title: 'Удалить задачу?', text: `${pad(hr)}:00 — ${existing.title}. Она исчезнет у всех троих.`, okText: 'Удалить', danger: true });
      if (!ok) return;
      s.close();
      const prev = { ...existing };
      tasks.delete(hr); replaceCard(hr); renderHeader();
      try {
        await api.deleteTask(existing.id);
        toast('Задача удалена', { timeout: 1500 });
        api.notify('schedule_change', `${myName()} удалил(а) задачу ${pad(hr)}:00 — «${prev.title}»`);
      } catch (e) {
        tasks.set(hr, prev); replaceCard(hr); renderHeader();
        toast(e.message || 'Не удалось удалить', { type: 'error' });
      }
    }

    const content = h('form', { class: 'sc-form', onSubmit: (e) => { e.preventDefault(); save(); } },
      h('div', { class: 'sc-label' }, 'Задача'), titleIn,
      h('div', { class: 'sc-label' }, 'Описание'), descIn,
      h('div', { class: 'sc-label' }, 'Категория'), catGrid,
      h('div', { class: 'sc-label' }, 'Статус'), stSeg,
      reasonWrap,
      saveBtn, delBtn);
    s = sheet({ title: `${formatShort(date)} · ${pad(hr)}:00`, content });
    if (!existing) setTimeout(() => titleIn.focus(), 250);
  }

  function openCheckin(hr, existing) {
    const noteIn = h('textarea', { class: 'textarea', rows: 3, placeholder: 'Например: гуляли по городу, ужинали вместе…' }, existing?.note || '');
    let wasted = !!existing?.wasted;
    const wastedBtn = h('button', { type: 'button', class: 'sc-toggle' });
    const renderW = () => {
      wastedBtn.className = 'sc-toggle' + (wasted ? ' is-on' : '');
      wastedBtn.replaceChildren(h('span', { class: 'sc-toggle-knob' }), h('span', null, 'Время потрачено впустую'));
    };
    renderW();
    wastedBtn.addEventListener('click', () => { wasted = !wasted; renderW(); });
    let s;
    const content = h('div', { class: 'sc-form' },
      h('p', { class: 'muted' }, 'Отметка вручную — сайт не следит за тобой и не знает, чем ты занимался. Это просто честная заметка для нас троих.'),
      noteIn, wastedBtn,
      h('button', {
        class: 'btn btn-primary sc-full', onClick: async () => {
          const payload = { trip_id: state.trip.id, date, hour: hr, note: noteIn.value.trim() || null, wasted };
          s.close();
          try {
            const row = await api.saveCheckin(payload);
            checkins = checkins.filter(c => !(c.hour === hr && c.user_id === state.user?.id));
            checkins.push(row || { ...payload, user_id: state.user?.id });
            replaceCard(hr);
            toast('Час отмечен', { type: 'success', timeout: 1500 });
          } catch (e) { toast(e.message || 'Не удалось сохранить', { type: 'error' }); }
        },
      }, 'Сохранить'));
    s = sheet({ title: `${pad(hr)}:00 — чем ты занимался?`, content });
  }

  // ---------- realtime ----------
  unsubs.push(store.on('change', (ev) => {
    if (!ev || !state.trip) return;
    const row = ev.new && Object.keys(ev.new).length ? ev.new : null;
    const old = ev.old || {};
    if (ev.table === 'hourly_tasks') {
      if (ev.eventType === 'DELETE') {
        for (const [hr, t] of tasks) if (t.id === old.id) { tasks.delete(hr); replaceCard(hr, !ev.own); renderHeader(); }
        return;
      }
      if (!row || row.trip_id !== state.trip.id) return;
      // moved away from this date/hour
      for (const [hr, t] of tasks) if (t.id === row.id && (row.date !== date || row.hour !== hr)) { tasks.delete(hr); replaceCard(hr); }
      if (row.date !== date) { renderHeader(); return; }
      const cur = tasks.get(row.hour);
      if (ev.own && cur && cur.updated_at && row.updated_at && cur.updated_at > row.updated_at) return;
      tasks.set(row.hour, row);
      replaceCard(row.hour, !ev.own);
      renderHeader();
    } else if (ev.table === 'hour_checkins') {
      if (ev.eventType === 'DELETE') { checkins = checkins.filter(c => c.id !== old.id); renderList(); return; }
      if (!row || row.trip_id !== state.trip.id || row.date !== date) return;
      checkins = checkins.filter(c => c.id !== row.id && !(c.hour === row.hour && c.user_id === row.user_id));
      checkins.push(row);
      replaceCard(row.hour, !ev.own);
    } else if (ev.table === 'daily_plans') {
      if (row && row.trip_id === state.trip.id && row.date === date) { plan = row; if (document.activeElement?.className !== 'sc-plan-title') renderHeader(); }
    }
  }));
  unsubs.push(store.on('trip', () => { if (state.trip) load(); }));

  // refresh "now" highlighting every minute
  let lastHour = T.nowParts(store.tz()).hour;
  const timer = setInterval(() => {
    const hNow = T.nowParts(store.tz()).hour;
    if (hNow !== lastHour) { lastHour = hNow; renderList(); }
  }, 30000);
  const onVis = () => { if (document.visibilityState === 'visible') load(); };
  document.addEventListener('visibilitychange', onVis);

  renderHeader();
  await load();

  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVis);
    unsubs.forEach(u => { try { u(); } catch {} });
  };
}

function myName() { return store.state.profile?.name || 'Один из братьев'; }
function pad(n) { return String(n).padStart(2, '0'); }
function formatShort(d) { try { return T.formatDateRu(d); } catch { return d; } }

function readDateParam(params) {
  if (params && typeof params.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) return params.date;
  if (params?.query?.date && /^\d{4}-\d{2}-\d{2}$/.test(params.query.date)) return params.query.date;
  const q = (location.hash.split('?')[1] || '');
  const d = new URLSearchParams(q).get('date');
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

function injectStyles() {
  if (document.getElementById('sc-styles')) return;
  const s = document.createElement('style');
  s.id = 'sc-styles';
  s.textContent = `
.sc-page{background:radial-gradient(120% 60% at 100% 0%,rgba(90,200,250,.14),transparent 60%),radial-gradient(100% 50% at 0% 10%,rgba(245,181,68,.12),transparent 60%)}
.sc-pad{padding:24px 16px}
.sc-header{position:sticky;top:0;z-index:5;padding:calc(14px + env(safe-area-inset-top,0px)) 16px 12px;background:linear-gradient(180deg,rgba(7,9,13,.92),rgba(7,9,13,.78));backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);border-bottom:1px solid var(--glass-border,rgba(255,255,255,.1));display:flex;flex-direction:column;gap:10px}
.sc-top{display:flex;justify-content:space-between;align-items:center;gap:12px}
.sc-h1{margin:0;font-size:28px;font-weight:800}
.sc-badge{display:flex;flex-direction:column;align-items:center;padding:8px 12px;border-radius:14px;font-size:11px;color:var(--muted)}
.sc-badge b{font-size:18px;color:var(--text)}
.sc-seg{display:flex;gap:6px;padding:4px;border-radius:14px;background:rgba(255,255,255,.06)}
.sc-segbtn,.sc-datepick{flex:1;min-height:40px;border:0;border-radius:11px;background:transparent;color:var(--text);font:inherit;font-weight:600;display:flex;align-items:center;justify-content:center;gap:6px;position:relative}
.sc-segbtn.is-active,.sc-datepick.is-active{background:rgba(255,255,255,.16)}
.sc-datepick input{position:absolute;inset:0;opacity:0;width:100%;height:100%}
.sc-days{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px}
.sc-days::-webkit-scrollbar{display:none}
.sc-day{flex:none;min-height:48px;padding:6px 12px;border-radius:14px;border:1px solid var(--glass-border,rgba(255,255,255,.1));background:rgba(255,255,255,.04);color:var(--text);display:flex;flex-direction:column;align-items:flex-start;font:inherit}
.sc-day.is-today{border-color:rgba(245,181,68,.6)}
.sc-day.is-active{background:var(--accent,#f5b544);color:#1a1200;border-color:transparent}
.sc-day-n{font-size:11px;opacity:.75}.sc-day-d{font-weight:700;font-size:14px}
.sc-plan-title{width:100%;min-height:44px;border:0;border-radius:12px;padding:0 12px;background:rgba(255,255,255,.06);color:var(--text);font:inherit;font-weight:600}
.sc-summary{display:flex;gap:6px;flex-wrap:wrap}
.sc-list{padding:12px 16px calc(110px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:10px}
.sc-card{display:grid;grid-template-columns:58px 1fr;gap:4px 10px;padding:12px;border-radius:20px;position:relative;transition:transform .2s,box-shadow .3s}
.sc-card.sc-filled::before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:4px;border-radius:4px;background:var(--cat)}
.sc-skel{height:76px;animation:scPulse 1.2s ease-in-out infinite}
@keyframes scPulse{50%{opacity:.5}}
.sc-time{font-weight:800;font-variant-numeric:tabular-nums;font-size:16px;padding-top:12px;display:flex;align-items:flex-start;gap:5px}
.sc-now-dot{width:8px;height:8px;border-radius:50%;background:var(--accent,#f5b544);margin-top:6px;box-shadow:0 0 0 4px rgba(245,181,68,.25);animation:scPulse 1.6s infinite}
.sc-now{box-shadow:inset 0 0 0 1.5px rgba(245,181,68,.7),0 10px 30px rgba(245,181,68,.12)}
.sc-past{opacity:.86}
.sc-main,.sc-empty-btn{grid-column:2;text-align:left;border:0;background:transparent;color:inherit;font:inherit;padding:8px 0;min-height:44px;width:100%;cursor:pointer}
.sc-empty-btn{display:flex;justify-content:space-between;align-items:center}
.sc-add{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.08)}
.sc-title{font-weight:700;font-size:16px}
.sc-st-done .sc-title{text-decoration:line-through;text-decoration-color:rgba(52,199,89,.7)}
.sc-st-cancelled .sc-title{text-decoration:line-through;opacity:.6}
.sc-desc{font-size:14px;margin-top:2px;white-space:pre-wrap}
.sc-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}
.sc-reason{font-size:12px}
.sc-who{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:12px}
.sc-quick{grid-column:2;display:flex;gap:6px;flex-wrap:wrap}
.sc-qbtn{min-height:40px;padding:0 12px;border-radius:12px;border:1px solid var(--glass-border,rgba(255,255,255,.12));background:rgba(255,255,255,.05);color:var(--text);font:inherit;font-size:14px;display:inline-flex;align-items:center;gap:5px}
.sc-qbtn.ok{color:#34c759}.sc-qbtn.bad{color:#ff6b61}
.sc-checkin{grid-column:2;display:flex;flex-direction:column;gap:4px;margin-top:4px}
.sc-ci-ask,.sc-ci-done{min-height:40px;border:1px dashed rgba(255,255,255,.18);border-radius:12px;background:transparent;color:var(--muted);font:inherit;font-size:13px;display:flex;align-items:center;gap:6px;padding:0 10px;text-align:left}
.sc-ci-done{border-style:solid;color:var(--text)}
.sc-ci-other{display:flex;align-items:center;gap:6px;font-size:12px}
.sc-flash{animation:scFlash 1.6s ease}
@keyframes scFlash{0%{box-shadow:0 0 0 2px var(--accent-2,#5ac8fa),0 0 30px rgba(90,200,250,.5);transform:scale(1.015)}100%{box-shadow:none;transform:none}}
.sc-form{display:flex;flex-direction:column;gap:8px}
.sc-label{font-size:13px;color:var(--muted);margin-top:6px}
.sc-cats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.sc-cat,.sc-stbtn{min-height:44px;border-radius:12px;border:1px solid var(--glass-border,rgba(255,255,255,.12));background:rgba(255,255,255,.04);color:var(--text);font:inherit;font-size:14px}
.sc-cat.is-active,.sc-stbtn.is-active{background:var(--chip);border-color:transparent;color:#0b0b0b;font-weight:700}
.sc-stseg{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}
.sc-full{width:100%;min-height:50px;margin-top:6px;display:flex;align-items:center;justify-content:center;gap:8px}
.sc-danger{color:var(--bad,#ff453a)}
.sc-toggle{display:flex;align-items:center;gap:10px;min-height:48px;border:0;background:transparent;color:var(--text);font:inherit;padding:0}
.sc-toggle-knob{width:46px;height:28px;border-radius:14px;background:rgba(255,255,255,.18);position:relative;transition:background .2s;flex:none}
.sc-toggle-knob::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s}
.sc-toggle.is-on .sc-toggle-knob{background:var(--warn,#ff9f0a)}
.sc-toggle.is-on .sc-toggle-knob::after{transform:translateX(18px)}
@media (min-width:600px){.sc-stseg{grid-template-columns:repeat(5,1fr)}.sc-cats{grid-template-columns:repeat(5,1fr)}}
`;
  document.head.appendChild(s);
}
