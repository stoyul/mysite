import { initMiniApp, syncMiniAppBack } from './miniapp.js';
import { productDestination } from './payments.js';
import { archetypes, byId } from './archetypes.js?v=20261210-7';
import { groups, baseCount, unsure, maxChoices, answerOrder, contextLabels, baseQuestion, validBaseAnswer, evaluate } from './quiz.js?v=20261210-7x3';
import { products, channelUrl, telegramPostUrl } from './content.js';
import { loadSession, saveSession, setConsent, hasConsent, attribution, track } from './session.js?v=20261210-7x3';

const app = document.querySelector('#app');
const routes = new Set(['home','profile','quiz','shop','privacy','impressum','gallery','result','guide']);
const standalone = document.documentElement.hasAttribute('data-offline') || location.protocol === 'file:';
const hostedPreview = document.documentElement.hasAttribute('data-hosted-preview');
const staticMode = standalone || hostedPreview;
const routeParams = () => new URLSearchParams(standalone ? location.hash.slice(1) : location.search);
const params = routeParams();
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn = (label,action,kind='cta') => `<button class="${kind}" type="button" data-action="${action}">${label}</button>`;
const art = (src,alt='') => `<div class="art${src?'':' missing'}">${src?`<img src="${esc(src)}" alt="${esc(alt)}">`:''}</div>`;
const nav = (label,view,kind='outline') => `<a class="${kind}" href="?view=${view}" data-nav="${view}">${label}</a>`;
const cut = () => evaluate(session.group,session.base);
let session = loadSession();
let current = getRoute();
let category = 'guides';
let animation = 0;
let busy = false;
let selection = [];
let demo = Object.hasOwn(byId,params.get('id')) ? params.get('id') : null;
let config = {telegram:false, channelUrl, telegramPostUrl, productLinks:{}, legal:{}};
let guideData = null;
let guideStatus = '';
let miniAppActive = false;
let deliveryStatus = '';
let deliveryAttempt = '';
let sendingResult = false;
const botChatUrl = 'https://t.me/soyuzyolimpa_bot';
const guideAccess = new URLSearchParams(location.hash.slice(1)).get('access');
const configured = staticMode ? Promise.resolve() : fetch('./api/config').then(r=>r.json()).then(value=>Object.assign(config,value)).catch(()=>{});

function getRoute() {
  const view = routeParams().get('view');
  return routes.has(view) ? view : 'home';
}
function move(view,{push=true,focus=true,id=null}={}) {
  clearTimeout(animation);
  busy = false;
  document.querySelector('#detail')?.close();
  current = view;
  demo = Object.hasOwn(byId,id) ? id : null;
  if (push) {
    const url = new URL(location.href);
    const query = routeParams();
    if (view==='home') query.delete('view'); else query.set('view',view);
    if (id) query.set('id',id); else query.delete('id');
    if (standalone) url.hash=query.toString();
    else {
      url.search=query.toString();
      if (view!=='guide' && new URLSearchParams(url.hash.slice(1)).has('access')) url.hash='';
    }
    if (url.href!==location.href) history.pushState(null,'',url);
  }
  render(focus);
}
function render(focus=true) {
  const screens = {home,profile,quiz,shop,privacy,impressum,gallery,result,guide};
  app.innerHTML = screens[current]();
  syncMiniAppBack();
  if (current==='result' && miniAppActive && session?.result && !demo) void sendMiniAppResult();
  if (focus) {
    window.scrollTo(0,0);
    const heading = app.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
    }
  }
}
function home() {
  return `<section class="hero">
    <img class="hero-image" src="./art/hero.webp" alt="" fetchpriority="high">
    <div class="hero-copy">
      <p class="eyebrow">Открой свой внутренний Олимп</p>
      <h1>Кто живет <em>внутри тебя?</em></h1>
      <p class="subtitle">Почему одни люди стремятся к любви, другие к свободе, третьи к признанию, а четвертые мечтают о тишине и покое?</p>
      <p class="intro">За нашими желаниями, решениями и поступками стоят разные потребности. Открой свой внутренний Олимп и узнай, какие из них особенно важны для тебя.</p>
      ${btn(session?'Продолжить знакомство':'Открыть свой Олимп','begin')}
      ${config.botUrl && !miniAppActive ? `<a class="outline" href="${esc(config.botUrl)}">Пройти в Telegram</a>` : ''}
      ${session?btn('Начать заново','restart','back'):''}
      <p class="price-note"><small>Бесплатно · 7 вопросов</small></p>
      <p class="privacy-note">Короткий результат доступен на сайте. Разбор всех образов можно найти в канале проекта в Telegram.</p>
      <div class="author"><strong>Юлия Стоянова</strong><small>Магистр психологии, автор книги и создатель проекта «Союзы Олимпа».</small></div>
    </div>
  </section>`;
}
function profile() {
  return `<section class="frame center enter">
    <h1>Чей внутренний Олимп ты хочешь исследовать?</h1>
    <p class="lead">Выбери, с каких образов начать. После теста сможешь прочитать оба набора.</p>
    <div class="profiles">${Object.entries(groups).map(([id,group])=>`<button class="profile" data-action="profile-${id}"><img src="${group.image}" alt=""><span>${group.name}</span></button>`).join('')}</div>
    <div class="actions">${nav('На главную','home','back')}</div>
  </section>`;
}
function quiz() {
  if (!session) return profile();
  if (session.result) return result();
  const step = session.cursor;
  const q = baseQuestion(session.group,step);
  selection = answerOrder(session.base[step]).slice();
  return `<section class="frame narrow question enter">
    <div class="progress-row">${btn('Назад','back','back')}<small>Вопрос ${step+1} из ${baseCount}</small></div>
    <div class="track" role="progressbar" aria-label="Вопросы" aria-valuemin="1" aria-valuemax="${baseCount}" aria-valuenow="${step+1}"><i style="width:${((step+1)/baseCount)*100}%"></i></div>
    <h1 id="question-title">${q.title}</h1>
    <p class="muted" id="answer-help">Выбери от одного до трех ответов. Начни с того, который больше всего про тебя.</p>
    <form id="question">
      <fieldset class="options" aria-labelledby="question-title" aria-describedby="answer-help">
        ${q.options.map(({id,text}) => {
          const priority = selection.indexOf(id) + 1;
          return `<button class="choice ranked-choice" type="button" data-choice="${id}" aria-pressed="${Boolean(priority)}"${priority ? ` aria-description="Приоритет ${priority}"` : ''}><span class="rank-number" aria-hidden="true">${priority || ''}</span><span>${text}</span></button>`;
        }).join('')}
      </fieldset>
      <p class="muted rank-status" data-rank-status role="status">${selection.length ? `Выбрано: ${selection.length} из ${maxChoices}.` : ''}</p>
      <div class="actions">
        <button class="cta" type="submit" ${selection.length?'':'disabled'}>${step===baseCount-1?'Посмотреть результат':'Далее'}</button>
        ${btn('Ни один ответ не подходит','skip','back')}
      </div>
    </form>
  </section>`;
}
function toggleAnswer(button, id) {
  const form = button.closest('form');
  const status = form.querySelector('[data-rank-status]');
  const index = selection.indexOf(id);
  if (index >= 0) selection.splice(index, 1);
  else if (selection.length < maxChoices) selection.push(id);
  else {
    status.textContent = 'Уже выбрано три ответа. Нажми на выбранный вариант, чтобы его убрать.';
    return;
  }

  for (const option of form.querySelectorAll('[data-choice]')) {
    const priority = selection.indexOf(option.dataset.choice) + 1;
    option.setAttribute('aria-pressed', String(Boolean(priority)));
    if (priority) option.setAttribute('aria-description', `Приоритет ${priority}`);
    else option.removeAttribute('aria-description');
    option.querySelector('.rank-number').textContent = priority || '';
  }
  status.textContent = selection.length ? `Выбрано: ${selection.length} из ${maxChoices}.` : '';
  form.querySelector('[type=submit]').disabled = !selection.length;
}
function recordAnswer(answer) {
  if (!session || session.result || !validBaseAnswer(session.group,session.cursor,answer)) return;
  session.base[session.cursor] = answer;
  track('question_answered',{number:session.cursor+1});
  session.cursor++;
  if (session.cursor===baseCount) return reveal();
  update();
}
function resultId() {
  const scoring=session?.result ? cut() : null;
  return demo || (scoring?.clear ? scoring.leaders[0] : null);
}
function result() {
  const scoring = demo ? null : session?.result ? cut() : null;
  if (!demo && !scoring) return home();
  const ids = demo ? [demo] : scoring.leaders;
  const images = ids.map(id=>byId[id]);
  const first = images[0];
  const areas = scoring?.clear ? scoring.rank.find(item=>item.id===first.id).areas.map(area=>contextLabels[area]) : [];
  const variants = (demo || scoring?.clear) ? first.variants?.map(id=>byId[id].name) : null;
  const others = scoring?.clear ? images.slice(1) : images;
  const title = demo || scoring?.clear ? first.name : images.length ? 'Какие образы откликнулись' : 'Пока без одного ведущего образа';
  return `<section class="frame editorial result enter">${art(first?.image ?? './art/hero.webp',first?.name)}<div>
    <p class="eyebrow">${demo?'Пример результата':scoring?.clear?'Вероятный ведущий архетип':'Твой результат'}</p>
    <h1 class="gold-text">${title}</h1>
    ${demo || scoring?.clear ? `<p class="lead">${first.summary}</p>`:
      images.length > 1 ? '<p class="lead">Эти образы оказались ближе всего по твоим ответам. Сравни их описания и посмотри, где чаще узнаешь себя.</p>':
      images.length === 1 ? '<p class="lead">Этот образ откликнулся в твоих ответах. Прочитай его описание и посмотри, в каких ситуациях ты узнаешь себя.</p>':
      '<p class="lead">По этим ответам выделить ведущий архетип пока рано. Начни с описаний и посмотри, где узнаешь себя.</p>'}
    ${areas.length ? `<p class="muted">Этот мотив повторился ${new Intl.ListFormat('ru').format(areas)}.</p>`:''}
    ${others.length && !demo ? `${scoring.clear?'<h2>Еще откликнулись</h2>':''}<ul class="result-list">${others.map(a=>`<li><strong>${a.name}</strong> · ${a.need}</li>`).join('')}</ul>`:''}
    ${variants?.length ? `<p class="muted">В разборе можно сравнить два проявления этого архетипа: ${new Intl.ListFormat('ru').format(variants)}.</p>`:''}
    <p class="muted">Результат приблизительный. В общении, в делах и наедине с собой могут проявляться разные архетипы. Чтобы понять, какой у тебя ведущий, сравни описания и понаблюдай, какие мотивы повторяются в твоей жизни.</p>
    <div class="actions">${!standalone && telegramPostUrl ? `<a class="cta" href="${esc(telegramPostUrl)}">Читать разбор архетипов в Telegram</a>` : btn('Читать разбор архетипов в Telegram','telegram')}${nav('Другие продукты проекта','shop')}</div>
    ${miniAppActive && !demo ? `<p role="status" id="bot-delivery">${deliveryStatus}</p>
      <div class="actions"><button class="outline" type="button" data-action="retry-bot" ${sendingResult?'disabled':''}>${sendingResult?'Проверяем отправку…':'Проверить отправку в чат'}</button>
      <a class="outline" data-action="open-bot-chat" href="${botChatUrl}">Открыть чат с ботом</a></div>` : '<p><small>Перейди в Telegram за ссылкой на разбор.</small></p>'}
  </div></section>`;
}
function guide() {
  if (!guideData) return `<section class="frame narrow enter"><h1>Архетипы Олимпа</h1>
    <p role="status">${guideStatus || 'Открой описания по ссылке из Telegram после проверки подписки.'}</p>
    ${btn('Читать разбор архетипов в Telegram','telegram')}</section>`;
  return `<section class="frame enter"><h1>Архетипы Олимпа</h1>
    <p class="lead">Прочитай все 17 образов. Вспомни, что повторяется в отношениях, в делах и в свободное время.</p>
    ${Object.entries(groups).map(([group,value])=>`<h2>${value.name}</h2><div class="tiles">${guideData.filter(a=>a.group===group).map(a=>`<details class="tile guide-card" id="guide-${a.id}">
      <summary><strong>${esc(a.name)}</strong><small>${esc(a.need)}</small></summary>
      <p>${esc(a.summary)}</p>
      ${a.parts?.length?`<dl class="facts">${a.parts.map(([label,body])=>`<div><dt>${esc(label)}</dt><dd>${esc(body)}</dd></div>`).join('')}</dl>`:''}
    </details>`).join('')}</div>`).join('')}
    <div class="actions">${nav('Другие продукты проекта','shop','cta')}</div></section>`;
}
async function loadGuide() {
  guideStatus = 'Открываем описания…';
  render(false);
  try {
    const response = await fetch('./api/archetypes',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({access:guideAccess})});
    if (!response.ok) throw Error();
    const data = await response.json();
    guideData = data.archetypes;
    if (current==='guide') {
      render(false);
      const featured = byId[data.featured]?.variants ?? [data.featured];
      for (const id of featured) {
        const card = document.getElementById('guide-'+id);
        if (card) card.open=true;
      }
    }
  } catch {
    guideStatus = 'Ссылка истекла или недоступна. Запроси новую через Telegram.';
    if (current==='guide') render(false);
  }
}
function gallery() {
  return `<section class="frame enter"><h1>Галерея архетипов</h1><p class="lead">Выбери любой образ, чтобы посмотреть пример результата.</p>
    <div class="tiles">${archetypes.map(a=>`<a class="tile gallery-tile" href="?view=result&amp;id=${a.id}" data-archetype="${a.id}"><img loading="lazy" src="${a.image}" alt=""><span>${a.name}</span></a>`).join('')}</div></section>`;
}
const cats = {guides:'PDF-гиды',main:'Книга, карты и курс'};
function shop() {
  return `<section class="frame store enter"><h1>Материалы «Союзов Олимпа»</h1><p class="lead">Выбери тему, которую хочешь разобрать глубже.</p>
    <div class="shop-tabs" role="group" aria-label="Категории">${Object.entries(cats).map(([id,title])=>`<button type="button" class="outline" data-category="${id}" aria-pressed="${id===category}">${title}</button>`).join('')}</div>
    <div class="tiles">${products.filter(p=>p.category===category).map(p=>`<button class="tile" data-product="${p.id}">${p.image?`<img class="tile-image" src="${p.image}" loading="lazy" alt="">`:''}
    <h3>${p.name}</h3><p class="muted">${p.description}</p></button>`).join('')}</div></section>`;
}
function privacy() {
  return `<section class="frame narrow legal enter"><h1>Конфиденциальность</h1>
    <p>Ответы и прогресс хранятся в этом браузере. Когда бот подключен, по кнопке получения материала сервер получает идентификатор ведущего образа и создает ссылку сроком на семь дней. Отдельные ответы в Telegram и рекламные системы не отправляются.</p>
    <p>При запуске бота сохраняются имя, имя пользователя Telegram, если оно задано, и идентификатор чата. При прохождении в Telegram бот сохраняет этапы и краткий результат, чтобы отправить его в чат. Дополнительные сообщения можно отключить командой /stop, а контакт и результат удалить командой /delete.</p>
    <p>Аналитика выключена по умолчанию. Если включить ее, сайт будет записывать этапы прохождения и метки рекламной ссылки. Ответы и названия личных результатов в события не включаются.</p>
    ${staticMode?'<p>В этой версии ответы хранятся в браузере, аналитика отключена.</p>':`<label class="consent"><input id="analytics" type="checkbox" ${hasConsent()?'checked':''}> Разрешаю отправлять события использования и метки источника для статистики проекта.</label>`}
    ${btn('Удалить прогресс из браузера','clear','outline')} <span id="privacy-status" role="status"></span>
    ${config.legal.privacyUrl?`<p><a href="${esc(config.legal.privacyUrl)}">Полная политика обработки данных</a></p>`:'<p><small>Для локальной демонстрации. Полная политика и контакты оператора добавляются перед публичным запуском.</small></p>'}
  </section>`;
}
function impressum() {
  return `<section class="frame narrow legal enter"><h1>Impressum</h1>
    <p>Проект «Союзы Олимпа». Юлия Стоянова, автор и создатель проекта.</p>
    ${config.legal.impressumUrl?`<a href="${esc(config.legal.impressumUrl)}">Сведения о владельце сайта и контакты</a>`:'<p class="muted">Демонстрационная версия проекта.</p>'}
  </section>`;
}
function dialog(title,body) {
  document.querySelector('#detail')?.remove();
  const el = document.createElement('dialog');
  el.id = 'detail';
  el.setAttribute('aria-labelledby','detail-title');
  el.innerHTML = `<form method="dialog"><button class="back dialog-close" aria-label="Закрыть">×</button></form><h2 id="detail-title">${title}</h2>${body}`;
  document.body.append(el);
  el.addEventListener('close',()=>el.remove(),{once:true});
  el.showModal();
}
function reveal() {
  session.result = true;
  saveSession(session);
  void sendMiniAppResult();
  track('test_completed',{count:baseCount});
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return showResult();
  busy = true;
  app.innerHTML = `<section class="opening result-opening"><img src="./art/hero.webp" alt=""><span aria-hidden="true">✧</span><h1>Твой внутренний Олимп раскрывается…</h1></section>`;
  app.querySelector('h1').tabIndex=-1;
  app.querySelector('h1').focus();
  animation = setTimeout(showResult,950);
}
function showResult() {
  track('result_viewed');
  move('result');
}
async function miniAppEvent(stage,fields={}) {
  if (!miniAppActive) return {};
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),12_000);
  try {
    const response=await fetch('./api/miniapp',{
      method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,signal:controller.signal,
      body:JSON.stringify({stage,initData:window.Telegram.WebApp.initData,...fields}),
    });
    return response.ok ? (await response.json()) ?? {} : {status:response.status};
  } catch {
    return {};
  } finally {
    clearTimeout(timeout);
  }
}
function showDeliveryStatus(message) {
  deliveryStatus=message;
  const status=document.querySelector('#bot-delivery');
  if (status) status.textContent=message;
  const button=document.querySelector('[data-action="retry-bot"]');
  if (button) {
    button.disabled=sendingResult;
    button.textContent=sendingResult?'Проверяем отправку…':'Проверить отправку в чат';
  }
}
function deliveryMessage(outcome) {
  switch (outcome.delivery) {
    case 'sent':
      return 'Результат отправлен. Открой чат с ботом, чтобы его увидеть.';
    case 'pending':
      return 'Отправка в очереди. Проверь чат через минуту.';
    case 'superseded':
      return 'Для этого чата есть более свежий результат. Открой чат с ботом.';
  }
  if (outcome.status===401) return 'Сеанс Telegram истек. Открой чат с ботом и снова нажми «Пройти тест», чтобы отправить сохраненный результат.';
  if (outcome.status===403 || outcome.delivery==='blocked') return 'Открой чат с ботом, разблокируй его при необходимости и нажми «Запустить». Затем вернись сюда и проверь отправку.';
  return 'Пока не удалось подтвердить отправку. Попробуй проверить еще раз через минуту.';
}
async function sendMiniAppResult(retry=false) {
  if (!miniAppActive || !session?.result || demo || sendingResult) return;
  if (!session.botAttempt) {
    try {
      session.botAttempt=crypto.randomUUID?.() ??
        [4,2,2,2,6].map(length=>Array.from(crypto.getRandomValues(new Uint8Array(length)),
          value=>value.toString(16).padStart(2,'0')).join('')).join('-');
      saveSession(session);
    } catch {
      showDeliveryStatus('Открой тест заново из чата с ботом, чтобы отправить результат.');
      return;
    }
  }
  const attempt=session.botAttempt;
  if (!retry && attempt===deliveryAttempt) return;
  deliveryAttempt=attempt;
  sendingResult=true;
  showDeliveryStatus('Связываемся с ботом…');
  const archetype=resultId();
  const matches=cut().leaders.filter(id=>id!==archetype);
  const outcome=await miniAppEvent('completed',{archetype,attempt,matches,retry});
  sendingResult=false;
  if (attempt!==session?.botAttempt) {
    if (current==='result') void sendMiniAppResult();
    return;
  }
  showDeliveryStatus(deliveryMessage(outcome));
}
function update() { saveSession(session); render(); }
async function openReport() {
  const id = resultId();
  track('telegram_clicked');
  if (standalone || demo) {
    dialog('Описания в Telegram',`<p>В рабочей версии бот открывает описания после проверки подписки.</p>
      <div class="actions"><a class="outline" href="${esc(config.channelUrl)}">Открыть канал</a>${btn('Посмотреть, как это работает','demo-start')}</div>`);
    return;
  }
  if (!config.telegram) {
    const post=config.telegramPostUrl;
    dialog('Разбор архетипов',`<p>${post?'Открой пост и подпишись на канал, чтобы сохранить разбор и получать новые материалы.':'Подпишись на канал проекта, чтобы увидеть разборы и новые материалы.'}</p><a class="cta" href="${esc(post || config.channelUrl)}">${post?'Открыть пост в Telegram':'Открыть канал в Telegram'}</a>`);
    return;
  }
  dialog('Переход в Telegram','<p role="status">Готовим персональную ссылку…</p>');
  const waiting = document.querySelector('#detail');
  try {
    const r = await fetch('./api/results',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,source:attribution(),analytics:hasConsent()})});
    if (!r.ok) throw Error();
    const {url} = await r.json();
    if (!waiting.isConnected || !waiting.open) return;
    dialog('Описания в Telegram',`<p>Открой бота и нажми «Запустить». Бот проверит подписку и даст ссылку на все 17 описаний.</p><a class="cta" href="${esc(url)}">Открыть Telegram</a>`);
  } catch {
    if (waiting.isConnected && waiting.open) dialog('Ссылка пока недоступна',`<p>Попробуй еще раз через несколько секунд.</p>${btn('Повторить','telegram')}`);
  }
}
document.addEventListener('error',event=>{
  const image=event.target;
  if (image instanceof HTMLImageElement) image.closest('.art')?.classList.add('missing');
},true);
document.addEventListener('click',async event=>{
  const target = event.target.closest('button,a[data-nav],a[data-archetype],a[data-action]');
  if (!target || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const {nav:page,action,archetype,product,category:filter,choice} = target.dataset;
  if (choice && current==='quiz' && !busy) return toggleAnswer(target,choice);
  if (page || archetype) {
    event.preventDefault();
    move(archetype?'result':page,{id:archetype});
    if (page==='home') track('landing_view');
    return;
  }
  if (filter) {
    category=filter;
    render(false);
    document.querySelector(`[data-category="${filter}"]`)?.focus();
    return;
  }
  if (product) {
    const p=products.find(item=>item.id===product);
    track('product_viewed',{product:p.id});
    const url=productDestination(p,config.productLinks);
    const link=url?'<a class="cta" href="'+esc(url)+'">Открыть страницу материала</a>':
      '<p class="muted">Условия получения появятся в канале проекта.</p><a class="cta" href="'+esc(config.channelUrl)+'">Открыть Telegram</a>';
    dialog(p.name,`<p>${p.description}</p>${link}`);
    return;
  }
  if (!action || busy) return;
  if (action==='begin') {
    if (!session) track('test_started');
    void miniAppEvent('started');
    move(session?.result?'result':session?'quiz':'profile');
    return;
  }
  if (action==='restart') {
    session=null;
    saveSession(null);
    track('test_started');
    deliveryStatus='';
    void miniAppEvent('started');
    return move('profile');
  }
  if (action.startsWith('profile-')) {
    const group=action.slice(-1);
    session={group,base:[],cursor:0};
    saveSession(session);
    track('profile_selected',{group});
    return move('quiz');
  }
  if (action==='back') {
    if (!session.cursor) return move('profile');
    session.cursor--;
    return update();
  }
  if (action==='skip') return recordAnswer(unsure);
  if (action==='clear') {
    session=null;
    saveSession(null);
    document.querySelector('#privacy-status').textContent='Прогресс удален.';
  }
  if (action==='telegram') {
    await configured;
    return openReport();
  }
  if (action==='retry-bot') return sendMiniAppResult(true);
  if (action==='open-bot-chat' && window.Telegram?.WebApp?.openTelegramLink) {
    event.preventDefault();
    window.Telegram.WebApp.openTelegramLink(botChatUrl);
  }
  if (action==='demo-start') return dialog('Канал «Союзы Олимпа»',`<p>В живом боте здесь открывается канал проекта. Деморежим имитирует успешную подписку.</p>${btn('Проверить подписку в демо','demo-verify')}`);
  if (action==='demo-verify') {
    guideData=archetypes;
    move('guide');
  }
});
document.addEventListener('change',event=>{
  if (event.target.id==='analytics') {
    setConsent(event.target.checked);
    if (event.target.checked) track('landing_view');
  }
});
document.addEventListener('submit',event=>{
  if (event.target.id!=='question' || busy) return;
  event.preventDefault();
  recordAnswer(selection.slice());
});
window.addEventListener('popstate',()=>move(getRoute(),{push:false,id:routeParams().get('id')}));
render(false);
if (!standalone) initMiniApp({
  onReady:()=>{
    if (staticMode || miniAppActive) return;
    miniAppActive=true;
    void miniAppEvent('opened');
    render(false);
  },
  canGoBack:()=>current!=='home',
  goBack:()=>{
    const details=document.querySelector('#detail');
    if (details?.open) { details.close(); return; }
    if (current==='quiz') {
      app.querySelector('[data-action="back"]')?.click();
      return;
    }
    move(demo?'gallery':'home');
  },
});
configured.then(()=>{if (['home','privacy','impressum','shop'].includes(current)) render(false)});
if (!staticMode && current==='guide' && guideAccess) loadGuide();
if (current==='home') track('landing_view');
