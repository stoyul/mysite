import { initMiniApp, syncMiniAppBack } from './miniapp.js';
import { productDestination } from './payments.js';
import { archetypes } from './archetypes.js';
import { groups, baseQuestion, evaluate } from './quiz.js';
import { insights, products } from './content.js';
import { loadSession, saveSession, setConsent, hasConsent, attribution, track } from './session.js';
import { byId, reportParts } from './report.js';

const app = document.querySelector('#app');
const stages = [0,1,'i2',2,3,'i4',4,5,'i6',6];
const routes = new Set(['home','profile','quiz','shop','privacy','impressum','gallery','result']);
const standalone = document.documentElement.hasAttribute('data-offline') || location.protocol === 'file:';
const hostedPreview = document.documentElement.hasAttribute('data-hosted-preview');
const staticMode = standalone || hostedPreview;
const routeParams = () => new URLSearchParams(standalone ? location.hash.slice(1) : location.search);
const params = routeParams();
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn = (label,action,kind='cta') => `<button class="${kind}" type="button" data-action="${action}">${label}</button>`;
const art = (src,alt='') => `<div class="art${src?'':' missing'}">${src?`<img src="${esc(src)}" alt="${esc(alt)}">`:''}</div>`;
const nav = (label,view,kind='outline') => `<a class="${kind}" href="?view=${view}" data-nav="${view}">${label}</a>`;
const price = cents => cents === 0 ? 'Бесплатно' : cents === null ? 'В разработке' : new Intl.NumberFormat('ru',{style:'currency',currency:'EUR'}).format(cents/100);
const cut = () => evaluate(session.group,session.base,session.extras);
let session = loadSession();
let current = getRoute();
let category = 'free';
let animation = 0;
let busy = false;
let demo = Object.hasOwn(byId,params.get('id')) ? params.get('id') : null;
let config = {telegram:false, legal:{}};
const configured = staticMode ? Promise.resolve() : fetch('/api/config').then(r=>r.json()).then(value=>Object.assign(config,value)).catch(()=>{});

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
    if (standalone) url.hash=query.toString(); else url.search=query.toString();
    if (url.href!==location.href) history.pushState(null,'',url);
  }
  render(focus);
}
function render(focus=true) {
  const screens = {home,profile,quiz,shop,privacy,impressum,gallery,result};
  app.innerHTML = screens[current]();
  syncMiniAppBack();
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
      ${session?btn('Начать заново','restart','back'):''}
      <p class="price-note"><small>Бесплатно · 7 вопросов · 2–3 минуты</small></p>
      <p class="privacy-note">Короткий результат доступен на сайте. ${hostedPreview?'Полное описание можно посмотреть в деморежиме.':'В Telegram полное описание открывается после подписки на канал проекта.'}</p>
      <div class="author"><strong>Юлия Стоянова</strong><small>Магистр психологии, автор книги и создатель проекта «Союзы Олимпа».</small></div>
    </div>
  </section>`;
}
function profile() {
  return `<section class="frame center enter">
    <h1>Чей внутренний Олимп ты хочешь исследовать?</h1>
    <p class="lead">Выбери набор мифологических образов, который тебе ближе. Потребности и качества из обоих наборов знакомы любому человеку.</p>
    <div class="profiles">${Object.entries(groups).map(([id,group])=>`<button class="profile" data-action="profile-${id}"><img src="${group.image}" alt=""><span>${group.name}</span></button>`).join('')}</div>
    <div class="actions">${nav('На главную','home','back')}</div>
  </section>`;
}
function quiz() {
  if (!session) return profile();
  const step = stages[session.cursor];
  if (typeof step==='string') return insight(Number(step.slice(1)));
  const extraIndex = session.cursor-stages.length;
  const scoring = extraIndex >= 0 ? evaluate(session.group,session.base,session.extras.slice(0,extraIndex)) : null;
  if (scoring && !scoring.question) return result();
  const q = scoring?.question ?? baseQuestion(session.group,step);
  const chosen = step===undefined ? session.extras[extraIndex] : session.base[step];
  const label = step===undefined ? `Уточнение ${extraIndex+1} из 3` : `Вопрос ${step+1} из 7`;
  return `<section class="frame narrow question enter">
    <div class="progress-row">${btn('Назад','back','back')}<small>${label}</small></div>
    <div class="track" role="progressbar" aria-label="Основные вопросы" aria-valuemax="7" aria-valuenow="${step??7}"><i style="width:${((step??7)/7)*100}%"></i></div>
    <h1 id="question-title">${q.title}</h1>
    ${scoring?'<p class="muted">В ответах проявилось несколько близких образов. Можно ответить еще или посмотреть, что получилось.</p>':''}
    <form id="question"><fieldset class="options" aria-labelledby="question-title">${q.options.map(o=>`<label class="choice"><input type="radio" name="answer" value="${o.id}" ${o.id===chosen?'checked':''} required><span>${o.text}</span></label>`).join('')}</fieldset>
      <div class="actions"><button class="cta" type="submit" ${chosen?'':'disabled'}>Продолжить</button>${scoring?btn('Посмотреть результат','skip','back'):''}</div>
    </form>
  </section>`;
}
function insight(number) {
  const item = insights[number];
  return `<section class="frame editorial enter">${art(item.image)}<div>
    <p class="eyebrow">${item.label}</p><h1>${item.title}</h1><p class="lead">${item.text}</p>
    <div class="actions">${btn('Продолжить','next-insight')}${btn('Назад','back','back')}</div>
  </div></section>`;
}
function resultId() { return demo && Object.hasOwn(byId,demo) ? demo : session?.result?.[0]; }
function result() {
  const id = resultId();
  const a = Object.hasOwn(byId,id) ? byId[id] : null;
  if (!a) return home();
  const close = demo ? [] : (session.result??[]).slice(1).map(id=>byId[id]).filter(Boolean);
  return `<section class="frame editorial result enter">${art(a.image,a.name)}<div>
    <p class="eyebrow">${demo?'Демонстрация результата':'Твой внутренний Олимп'}</p>
    <h1 class="gold-text">${a.name}</h1><p class="portrait-title">${a.title}</p>
    <p class="lead">${demo?'Пример того, как выглядит результат.':'По твоим ответам тебе ближе всего этот архетипический образ.'} ${a.summary}</p>
    <dl class="facts"><div><dt>Ведущая потребность</dt><dd>${a.need}</dd></div><div><dt>Что может задевать</dt><dd>${a.shadow}</dd></div><div><dt>Что можно попробовать сегодня</dt><dd>${a.practice}</dd></div></dl>
    ${close.length?`<p class="muted">В твоих ответах также звучат образы: ${close.map(x=>x.name).join(', ')}.</p>`:''}
    <div class="actions">${btn('Получить полное описание','telegram')}${demo?nav('К галерее','gallery','back'):btn('Пройти заново','restart','back')}</div>
    <p><small>${hostedPreview?'В этой версии полное описание открывается прямо здесь.':`Персональный материал бесплатно в Telegram после подписки.${demo?' В деморежиме материал открывается здесь.':''}`}</small></p>
    <small>Авторский инструмент самопознания. Опросник не проходил научную психодиагностическую валидацию.</small>
  </div></section>`;
}
function gallery() {
  return `<section class="frame enter"><h1>Галерея архетипов</h1><p class="lead">Выбери любой образ, чтобы посмотреть пример результата.</p>
    <div class="tiles">${archetypes.map(a=>`<a class="tile gallery-tile" href="?view=result&amp;id=${a.id}" data-archetype="${a.id}"><img loading="lazy" src="${a.image}" alt=""><span>${a.name}</span></a>`).join('')}</div></section>`;
}
const cats = {free:'Бесплатно',guides:'PDF-материалы',main:'Книга, карты и программы'};
function shop() {
  return `<section class="frame store enter"><h1>Сокровищница Олимпа</h1><p class="lead">Материалы Юлии Стояновой о потребностях, отношениях и реализации.</p>
    <div class="shop-tabs" role="group" aria-label="Категории">${Object.entries(cats).map(([id,title])=>`<button type="button" class="outline" data-category="${id}" aria-pressed="${id===category}">${title}</button>`).join('')}</div>
    <div class="tiles">${products.filter(p=>p.category===category).map(p=>`<button class="tile" data-product="${p.id}">${p.image?`<img class="tile-image" src="${p.image}" loading="lazy" alt="">`:''}
    <h3>${p.name}</h3><p class="muted">${p.description}</p><span class="price">${price(p.cents)}</span></button>`).join('')}</div></section>`;
}
function privacy() {
  return `<section class="frame narrow legal enter"><h1>Конфиденциальность</h1>
    <p>Ответы и прогресс хранятся в этом браузере. Когда бот подключен, по кнопке получения материала сервер получает идентификатор ведущего образа и создает ссылку сроком на семь дней. Отдельные ответы в Telegram и рекламные системы не отправляются.</p>
    <p>При запуске подключенного бота Telegram передает ему идентификатор чата. Бот проверяет подписку на канал, чтобы выдать материал. Обучающие сообщения включаются по отдельному согласию. Отключить их можно командой /stop.</p>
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
function reveal(leaders) {
  session.result = leaders;
  saveSession(session);
  track('test_completed',{count:7+session.extras.length});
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
function update() { saveSession(session); render(); }
async function openReport() {
  const id = resultId();
  const a = Object.hasOwn(byId,id) ? byId[id] : null;
  if (!a) return;
  track('telegram_clicked');
  if (demo || !config.telegram) {
    dialog('Telegram в деморежиме',`<p>В подключенном боте человек запускает чат, подписывается на канал и подтверждает подписку. Здесь можно посмотреть этот сценарий без Telegram.</p>${btn('Запустить демобот','demo-start')}`);
    return;
  }
  dialog('Переход в Telegram','<p role="status">Готовим персональную ссылку…</p>');
  const waiting = document.querySelector('#detail');
  try {
    const r = await fetch('/api/results',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:a.id,source:attribution(),analytics:hasConsent()})});
    if (!r.ok) throw Error();
    const {url} = await r.json();
    if (!waiting.isConnected || !waiting.open) return;
    dialog('Твой материал в Telegram',`<p>Открой бота и нажми «Запустить». Бот подскажет, как получить описание.</p><a class="cta" href="${esc(url)}">Открыть Telegram</a>`);
  } catch {
    if (waiting.isConnected && waiting.open) dialog('Ссылка пока недоступна',`<p>Попробуй еще раз через несколько секунд.</p>${btn('Повторить','telegram')}`);
  }
}
document.addEventListener('error',event=>{
  const image=event.target;
  if (image instanceof HTMLImageElement) image.closest('.art')?.classList.add('missing');
},true);
document.addEventListener('click',async event=>{
  const target = event.target.closest('button,a[data-nav],a[data-archetype]');
  if (!target || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const {nav:page,action,archetype,product,category:filter} = target.dataset;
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
    const url=productDestination(p);
    const link=p.id==='test'?nav('Открыть тест','home','cta'):p.id==='report'?nav('Посмотреть примеры','gallery','cta'):
      url?`<a class="cta" href="${esc(url)}">Открыть материал</a>`:'<p class="muted">Материал пока недоступен. Здесь появится ссылка, когда он будет готов.</p>';
    dialog(p.name,`<p>${p.description}</p><p class="price">${price(p.cents)}</p>${link}`);
    return;
  }
  if (!action || busy) return;
  if (action==='begin') {
    if (!session) track('test_started');
    move(session?.result?'result':session?'quiz':'profile');
    return;
  }
  if (action==='restart') {
    session=null;
    saveSession(null);
    track('test_started');
    return move('profile');
  }
  if (action.startsWith('profile-')) {
    const group=action.slice(-1);
    session={group,base:[],extras:[],cursor:0};
    saveSession(session);
    track('profile_selected',{group});
    return move('quiz');
  }
  if (action==='back') {
    if (!session.cursor) return move('profile');
    session.cursor--;
    return update();
  }
  if (action==='next-insight') {
    session.cursor++;
    return update();
  }
  if (action==='skip') {
    session.extras = session.extras.slice(0,session.cursor-stages.length);
    return reveal(cut().leaders);
  }
  if (action==='clear') {
    session=null;
    saveSession(null);
    document.querySelector('#privacy-status').textContent='Прогресс удален.';
  }
  if (action==='telegram') {
    await configured;
    return openReport();
  }
  if (action==='demo-start') return dialog('Канал «Союзы Олимпа»',`<p>В живом боте здесь открывается канал проекта. Деморежим имитирует успешную подписку.</p>${btn('Проверить подписку в демо','demo-verify')}`);
  if (action==='demo-verify') {
    const id=resultId();
    const a=Object.hasOwn(byId,id) ? byId[id] : null;
    if (a) dialog(a.name,`<p>${a.summary}</p><dl class="facts">${reportParts(a).map(([name,value])=>`<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`);
  }
});
document.addEventListener('change',event=>{
  if (event.target.name==='answer') document.querySelector('#question [type=submit]').disabled=false;
  if (event.target.id==='analytics') {
    setConsent(event.target.checked);
    if (event.target.checked) track('landing_view');
  }
});
document.addEventListener('submit',event=>{
  if (event.target.id!=='question' || busy) return;
  event.preventDefault();
  const id=new FormData(event.target).get('answer');
  if (!id) return;
  const step=stages[session.cursor];
  const extraIndex=session.cursor-stages.length;
  if (typeof step==='number') {
    if (session.base[step]!==id) {
      session.base.splice(step,1,id);
      session.extras=[];
    }
  } else {
    session.extras.splice(extraIndex,session.extras.length-extraIndex,id);
  }
  delete session.result;
  track('question_answered',{number:typeof step==='number'?step+1:8+extraIndex});
  session.cursor++;
  if (session.cursor>=stages.length) {
    const scoring=cut();
    if (!scoring.question) return reveal(scoring.leaders);
  }
  if (typeof stages[session.cursor]==='string') track('insight_viewed',{number:Number(stages[session.cursor].slice(1))});
  update();
});
window.addEventListener('popstate',()=>move(getRoute(),{push:false,id:routeParams().get('id')}));
render(false);
if (hostedPreview) initMiniApp({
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
configured.then(()=>{if (['privacy','impressum'].includes(current)) render(false)});
if (current==='home') track('landing_view');
