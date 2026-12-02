'use strict';
const app = document.getElementById('app');
let cards = [];
let marks = {};
try { marks = JSON.parse(localStorage.getItem('olympus-card-marks') || '{}'); }
catch { marks = {}; }
if (!marks || typeof marks !== 'object' || Array.isArray(marks)) marks = {};

const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const imagePath = index => 'assets/portrait' + String(index + 1).padStart(2, '0') + '.jpg';
const fullName = card => card.name + (card.facet ? ' ' + card.facet : '');

function tile(card, index) {
  return '<a class="tile" href="#card-' + (index + 1) + '"><img src="' + imagePath(index)
    + '" alt="" loading="lazy" width="394" height="557"><h3>'
    + escapeHtml(card.name) + '</h3>' + (card.facet ? '<span class="facet">' + escapeHtml(card.facet) + '</span>' : '')
    + '<p class="tile-summary">' + escapeHtml(card.summary) + '</p></a>';
}

function catalog() {
  document.title = 'Архетипы Олимпа · Юлия Стоянова';
  app.innerHTML = '<section class="catalog" id="catalog"><h1>Архетипы Олимпа</h1><p class="intro">'
    + 'Выберите образ и вспомните, когда похожая ситуация случалась в вашей жизни. '
    + 'В каждой карточке есть ситуации из отношений, работы и обращения с деньгами.</p>'
    + '<h2 class="group-title">Женские образы</h2><div class="grid">' + cards.slice(0, 9).map(tile).join('')
    + '</div><h2 class="group-title">Мужские образы</h2><div class="grid">'
    + cards.slice(9).map((card, index) => tile(card, index + 9)).join('') + '</div></section>';
}

function journal(profile) {
  const topics = [
    ['relationships', 'В отношениях'],
    ['money', 'В деньгах'],
    ['work', 'В работе']
  ];
  const sections = topics.map(([id, title]) =>
    '<section class="journal-topic" aria-labelledby="topic-' + id + '"><h3 id="topic-' + id + '">'
    + title + '</h3><p>' + escapeHtml(profile[id]) + '</p></section>'
  ).join('');
  return '<section class="journal" aria-label="Архетип в жизни">'
    + '<div class="scene"><h2>Сцена из жизни</h2><p>' + escapeHtml(profile.scene) + '</p></div>'
    + '<div class="journal-topics">' + sections + '</div></section>';
}

function reader(index) {
  const card = cards[index];
  const lines = card.lines;
  document.title = fullName(card) + ' · Архетипы Олимпа';
  const checks = lines.slice(1, 4).map((text, item) => {
    const key = index + '-' + item;
    return '<label class="check"><input type="checkbox" data-key="' + key + '"'
      + (marks[key] ? ' checked' : '') + '><span>' + escapeHtml(text) + '</span></label>';
  }).join('');
  app.innerHTML = '<section class="reader"><nav class="reader-nav" aria-label="Навигация карточек">'
    + '<a href="#catalog">Все архетипы</a><span>' + (index + 1) + ' из 17</span></nav><article class="card">'
    + '<header class="card-hero"><div class="card-heading"><p class="eyebrow">'
    + (index < 9 ? 'Женские образы' : 'Мужские образы') + '</p><h1>' + escapeHtml(card.name) + '</h1>'
    + (card.facet ? '<p class="facet">' + escapeHtml(card.facet) + '</p>' : '')
    + '<p class="need">' + escapeHtml(card.need) + '</p><blockquote>«' + escapeHtml(lines[0]) + '»</blockquote></div>'
    + '<img class="portrait" src="' + imagePath(index) + '" alt="' + escapeHtml(fullName(card))
    + '" width="394" height="557"></header>' + journal(card.journal)
    + '<div class="card-body"><h2>Узнаете себя?</h2>'
    + '<p class="hint" id="save-hint">Отметки сохраняются в этом браузере.</p><div class="checklist">' + checks + '</div>'
    + '<div class="states"><section><h3>Когда мне этого не хватает</h3><p>' + escapeHtml(lines[4])
    + '</p></section><section><h3>Когда у меня есть опора</h3><p>' + escapeHtml(lines[5])
    + '</p></section></div><section class="question"><h3>Вопрос для себя</h3><p>' + escapeHtml(lines[6])
    + '</p></section><aside class="guides-cta" aria-label="PDF-гиды Союзов Олимпа"><h2>Продолжить знакомство с архетипами</h2><p>Выберите PDF-гид о том, что хотите разобрать подробнее: отношения, общение, конфликты или реализацию.</p><a href="../?view=shop">Посмотреть PDF-гиды</a></aside></div></article><nav class="bottom-nav" aria-label="Следующая карточка">'
    + (index > 0 ? '<a href="#card-' + index + '">Предыдущая</a>' : '<a href="#catalog">Все архетипы</a>')
    + (index < 16 ? '<a href="#card-' + (index + 2) + '">Следующая</a>' : '<a href="#catalog">Все архетипы</a>')
    + '</nav></section>';
  app.querySelectorAll('input[data-key]').forEach(input => {
    input.addEventListener('change', () => {
      marks[input.dataset.key] = input.checked;
      try {
        localStorage.setItem('olympus-card-marks', JSON.stringify(marks));
        document.getElementById('save-hint').textContent = 'Отметки сохранены в этом браузере.';
      } catch {
        document.getElementById('save-hint').textContent = 'Отметки действуют, пока эта страница открыта.';
      }
    });
  });
}

function render() {
  const match = location.hash.match(/^#card-(\d+)$/);
  const index = match ? Number(match[1]) - 1 : -1;
  if (index >= 0 && index < cards.length) {
    reader(index);
    window.scrollTo({top: 0, behavior: 'instant'});
  } else {
    catalog();
    if (location.hash === '#catalog') {
      document.getElementById('catalog').scrollIntoView({behavior: 'instant'});
    } else window.scrollTo({top: 0, behavior: 'instant'});
  }
}
fetch('cards.json?v=3')
  .then(response => {
    if (!response.ok) throw new Error('Cards unavailable');
    return response.json();
  })
  .then(data => {
    cards = data;
    render();
    window.addEventListener('hashchange', render);
  })
  .catch(() => {
    app.innerHTML = '<p class="loading">Не удалось открыть карточки. Обновите страницу.</p>';
  });
