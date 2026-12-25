// «Идеи и предложения» (25.12, владелец): карточка в меню ≡ и окно «Что улучшить в Торгане?». Идея приходит в чат
// поддержки (POST /api/ideas) — там же команда и отвечает. В приложении — IdeaSheet.swift.
import { $, $$, S, api, html } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';

// Тема → иконка на плитке (в приложении те же — IdeaSheet.swift).
const ICON = { 'Поиск': 'search', 'Подача': 'plusCircle', 'Чат': 'chat', 'Фото и видео': 'camera', 'Скорость': 'bolt', 'Внешний вид': 'eye' };

export const ideaCard = () => html`<button type="button" class="idea-card" data-idea><span class="idea-txt"><b>Идеи и предложения</b><small>Что улучшить в Торгане? Читаем каждую</small>
  <em>Предложить${ic('right', 15, 2.4)}</em></span><img src="/assets/pics/idea.webp" alt="" width="83" height="88"></button>`;

export function openIdeas() {
  openModal(String(html`<div class="idea-head"><img src="/assets/pics/idea.webp" alt="" width="72" height="76"><h2>Что улучшить в Торгане?</h2><p class="muted">Выберите темы и расскажите, чего не хватает</p></div>
    <form id="idea-form"><div class="idea-topics" role="group" aria-label="О чём идея">${(S.config.ideaTopics || []).map((t) => html`<button type="button" aria-pressed="false" data-topic="${t}">${ic(ICON[t] || 'sparkle', 25, 2)}<span>${t}</span></button>`)}</div>
      <textarea class="textarea" name="text" rows="4" maxlength="1500" placeholder="Например: хочу сохранять поиск по району" aria-label="Ваша идея"></textarea>
      <p class="idea-note">Ответим в чате поддержки</p>
      <div class="modal-actions"><button type="button" class="btn btn-soft" data-later>Позже</button><button type="submit" class="btn btn-accent">Отправить</button></div></form>`), (m, close) => {
    $$('[data-topic]', m).forEach((b) => { b.onclick = () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); });
    $('[data-later]', m).onclick = close;
    $('#idea-form', m).onsubmit = async (e) => {
      e.preventDefault();
      const send = $('[type=submit]', m); send.disabled = true;
      try {
        await api('POST', '/api/ideas', { topics: $$('[data-topic][aria-pressed=true]', m).map((b) => b.dataset.topic), text: $('[name=text]', m).value });
        close(); toast('Спасибо! Прочитаем и ответим в чате поддержки');
      } catch (ex) { send.disabled = false; toast(ex.message, true); }
    };
  });
}
