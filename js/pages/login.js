import { sb } from '../supabase.js';
import { h, icon, heroBackground, toast } from '../ui.js';
import { BACKGROUNDS } from '../../config.js';

export async function mount(root) {
  root.classList.add('page-login');
  const email = h('input', { class: 'input', type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Логин (например, ozodbek)', required: true });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: 'Пароль', required: true });
  const toggle = h('button', { type: 'button', class: 'input-addon', 'aria-label': 'Показать пароль', onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    toggle.replaceChildren(icon(pass.type === 'password' ? 'eye' : 'eye-off', 18));
  } }, icon('eye', 18));
  const err = h('div', { class: 'form-error', role: 'alert' });
  const btn = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'submit' }, 'Войти');

  const form = h('form', { class: 'login-card glass', onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true; btn.textContent = 'Входим…';
    const { error } = await sb.auth.signInWithPassword({ email: (() => { const v = email.value.trim().toLowerCase(); return v.includes('@') ? v : `${v}@ake.local`; })(), password: pass.value });
    btn.disabled = false; btn.textContent = 'Войти';
    if (error) {
      err.textContent = /Invalid login/i.test(error.message) ? 'Неверный логин или пароль.'
        : /Email not confirmed/i.test(error.message) ? 'Email ещё не подтверждён. Попросите администратора подтвердить аккаунт в Supabase.'
        : /fetch|network/i.test(error.message) ? 'Нет связи с сервером. Проверьте интернет.'
        : error.message;
      return;
    }
    toast('С возвращением!', { type: 'success' });
    // app.js reacts to SIGNED_IN, loads the workspace and opens #/home
  } },
    h('div', { class: 'field' }, h('span', { class: 'input-wrap' }, h('span', { class: 'input-ic' }, icon('mail', 18)), email)),
    h('div', { class: 'field' }, h('span', { class: 'input-wrap' }, h('span', { class: 'input-ic' }, icon('lock', 18)), pass, toggle)),
    err, btn,
    h('p', { class: 'muted small center', style: 'margin:14px 0 0' }, 'Аккаунты создаёт администратор. Регистрация закрыта — только для троих братьев.'),
  );

  root.append(
    heroBackground(BACKGROUNDS.login, { overlay: 'strong' }),
    h('div', { class: 'login-wrap' },
      h('div', { class: 'login-brand fade-up' },
        h('div', { class: 'brand-mark' }, icon('mountain', 30)),
        h('h1', { class: 'brand-title' }, 'AKE UKELAR'),
        h('div', { class: 'brand-motto' }, 'Every Hour Matters'),
        h('p', { class: 'brand-quote' }, '«Мы не знаем, сколько ещё раз соберёмся вместе. Поэтому каждый час имеет значение».')),
      h('div', { class: 'fade-up delay-1' }, form)),
  );
  setTimeout(() => email.focus(), 300);
  return () => {};
}
