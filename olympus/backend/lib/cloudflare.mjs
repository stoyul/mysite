import {createHmac,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import Astronomy from '../../../moon/assets/astronomy.js';
import { DurableObject } from 'cloudflare:workers';
import { createStore } from './store.js';
import { createApi } from './api.js';
import { readSettings } from './config.js';

const DAY=86400000, GRACE=10*60000, LINK='https://yuliastoyanova.com/calendar/';
const tokenRe=/^[A-Za-z0-9_-]{43}$/, nonceRe=/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{16}$/;
const digest=s=>createHash('sha256').update(s).digest('hex');
const tag=(secret,n)=>createHmac('sha256',secret).update('olympus-calendar-v1:'+n).digest().subarray(0,12).toString('base64url');
function validNonce(p,secret){if(!nonceRe.test(p||''))return false;const [n,s]=p.split('.');return timingSafeEqual(Buffer.from(s),Buffer.from(tag(secret,n)));}
export function validZone(zone){if(typeof zone!=='string'||zone.length>80||!/^[-A-Za-z0-9_+\/]+$/.test(zone))return false;try{new Intl.DateTimeFormat('en',{timeZone:zone});return true}catch{return false}}
const civilFmt=new Map();
function parts(zone,ms){let fmt=civilFmt.get(zone);if(!fmt){fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});civilFmt.set(zone,fmt)}const p=Object.fromEntries(fmt.formatToParts(ms).map(v=>[v.type,v.value]));return {date:p.year+'-'+p.month+'-'+p.day,y:+p.year,m:+p.month,d:+p.day,h:+p.hour,min:+p.minute}}
function plusDay(date,days){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
function localAt(date,minute,zone){const [y,m,d]=date.split('-').map(Number),h=Math.floor(minute/60),min=minute%60;const aim=Date.UTC(y,m-1,d,h,min);let guess=aim;for(let i=0;i<4;i++){const p=parts(zone,guess);guess+=aim-Date.UTC(p.y,p.m-1,p.d,p.h,p.min)}const p=parts(zone,guess);if(p.date!==date||p.h!==h||p.min!==min)return null;return guess}
export function nextCalendarDelivery(zone,minute=540,now=Date.now()){const today=parts(zone,now).date;for(let i=0;i<=4;i++){const date=plusDay(today,i),time=localAt(date,minute,zone);if(time!==null&&time>now)return {date,time};}throw Error('No matching time')}
const validMinute=m=>Number.isInteger(m)&&m>=0&&m<1440;
const signs=['в Овне','в Тельце','в Близнецах','в Раке','во Льве','в Деве','в Весах','в Скорпионе','в Стрельце','в Козероге','в Водолее','в Рыбах'];
const week=[
['Аполлон · Солнце','Назови одно достижение и один навык, которому хочешь научиться.'],
['Артемида · Луна','Выдели время для выбранного тобой дела и назови одну личную границу.'],
['Арес · Марс','Сделай один конкретный шаг в деле, которое откладываешь.'],
['Гермес · Меркурий','Задай открытый вопрос или попробуй новый маршрут.'],
['Зевс · Юпитер','Выбери решение, которое принесет пользу и другим.'],
['Афродита · Венера','Создай один красивый момент в обычном дне.'],
['Аид · Сатурн','Реши, какое обязательство стоит завершить.']
];
export function dailyCalendarMessage(row,A=Astronomy){const at=new Date(row.next_at),angle=A.MoonPhase(at),sign=signs[Math.floor(((A.EclipticGeoMoon(at).lon%360+360)%360)/30)],illum=Math.round(A.Illumination('Moon',at).phase_fraction*100),newMoon=A.SearchMoonPhase(0,at,-40)?.date;const age=newMoon?(+at-+newMoon)/DAY:null;const phase=angle<1||angle>359?'Новолуние':angle<89?'Растущая Луна':angle<91?'Первая четверть':angle<179?'Растущая Луна':angle<181?'Полнолуние':angle<269?'Убывающая Луна':angle<271?'Последняя четверть':'Убывающая Луна';const [figure,practice]=week[new Date(row.next_date+'T12:00:00Z').getUTCDay()];const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'full',timeZone:row.zone}).format(at);return ['СОЮЗЫ ОЛИМПА · Календарь',date,figure,phase+' · Луна '+sign+' · '+illum+'% освещено',age===null?'':(Math.floor(age)+1)+'-е сутки от астрономического новолуния (не расчет от восхода)','Рекомендация дня: '+practice,'Символический повод для самонаблюдения.','','Открыть календарь: '+LINK,'Отключить: /calendar_off'].filter(Boolean).join('\n')}
export function createDailyCalendar(db,txn){
db.exec(`
CREATE TABLE IF NOT EXISTS calendar_pending (nonce_hash TEXT PRIMARY KEY, manage_hash TEXT UNIQUE NOT NULL, zone TEXT NOT NULL, minute INTEGER NOT NULL, expires INTEGER NOT NULL, chat_id TEXT);
CREATE TABLE IF NOT EXISTS calendar_subscriptions (chat_id TEXT PRIMARY KEY, manage_hash TEXT UNIQUE NOT NULL, zone TEXT NOT NULL, minute INTEGER NOT NULL, consent_at INTEGER NOT NULL, next_at INTEGER NOT NULL, next_date TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS calendar_due ON calendar_subscriptions(next_at);
CREATE TABLE IF NOT EXISTS calendar_receipts (chat_id TEXT NOT NULL, local_date TEXT NOT NULL, claimed_at INTEGER NOT NULL, PRIMARY KEY(chat_id,local_date));`);
const run=(s,...p)=>db.prepare(s).run(...p),get=(s,...p)=>db.prepare(s).get(...p),all=(s,...p)=>db.prepare(s).all(...p);
const asPublic=r=>({enabled:true,zone:r.zone,minute:r.minute,nextAt:r.next_at});
return {
 issue(zone,minute,secret,now=Date.now()){if(!validZone(zone)||!validMinute(minute)||!secret)return null;const n=randomBytes(16).toString('base64url'),signed=n+'.'+tag(secret,n),manage=randomBytes(32).toString('base64url'),expires=now+10*60000;run('INSERT INTO calendar_pending(nonce_hash,manage_hash,zone,minute,expires) VALUES(?,?,?,?,?)',digest(n),digest(manage),zone,minute,expires);return {start:'cal_'+signed.replace('.','_'),manage,expires};},
 parse(payload,secret){const p=String(payload||'');if(!/^cal_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{16}$/.test(p))return null;const signed=p.slice(4,26)+'.'+p.slice(27);return validNonce(signed,secret)?signed.split('.')[0]:null;},
 claim(payload,id,secret,now=Date.now()){const n=this.parse(payload,secret);if(!n)return null;return txn(()=>{const row=get('SELECT * FROM calendar_pending WHERE nonce_hash=? AND expires>?',digest(n),now);if(!row||row.chat_id&&row.chat_id!==id)return null;run('UPDATE calendar_pending SET chat_id=? WHERE nonce_hash=?',id,digest(n));return {zone:row.zone,minute:row.minute};});},
 confirm(payload,id,secret,now=Date.now()){const n=this.parse(payload,secret);if(!n)return null;return txn(()=>{const row=get('SELECT * FROM calendar_pending WHERE nonce_hash=? AND chat_id=? AND expires>?',digest(n),id,now);if(!row)return null;const next=nextCalendarDelivery(row.zone,row.minute,now);run('INSERT INTO calendar_subscriptions(chat_id,manage_hash,zone,minute,consent_at,next_at,next_date) VALUES(?,?,?,?,?,?,?) ON CONFLICT(chat_id) DO UPDATE SET manage_hash=excluded.manage_hash,zone=excluded.zone,minute=excluded.minute,consent_at=excluded.consent_at,next_at=excluded.next_at,next_date=excluded.next_date',id,row.manage_hash,row.zone,row.minute,now,next.time,next.date);run('DELETE FROM calendar_pending WHERE nonce_hash=?',digest(n));return {enabled:true,zone:row.zone,minute:row.minute,nextAt:next.time};});},
 status(manage,now=Date.now()){if(!tokenRe.test(manage||''))return {enabled:false};const hash=digest(manage),sub=get('SELECT * FROM calendar_subscriptions WHERE manage_hash=?',hash);if(sub)return asPublic(sub);return {enabled:false,pending:!!get('SELECT 1 FROM calendar_pending WHERE manage_hash=? AND expires>?',hash,now)}},
 update(manage,zone,minute,now=Date.now()){if(!tokenRe.test(manage||'')||!validZone(zone)||!validMinute(minute))return null;const next=nextCalendarDelivery(zone,minute,now);run('UPDATE calendar_subscriptions SET zone=?,minute=?,next_at=?,next_date=? WHERE manage_hash=?',zone,minute,next.time,next.date,digest(manage));return this.status(manage,now)},
 off(manage){if(tokenRe.test(manage||'')){const h=digest(manage);txn(()=>{run('DELETE FROM calendar_pending WHERE manage_hash=?',h);run('DELETE FROM calendar_subscriptions WHERE manage_hash=?',h)})}return {enabled:false}},
 disable(id){txn(()=>{run('DELETE FROM calendar_pending WHERE chat_id=?',id);run('DELETE FROM calendar_subscriptions WHERE chat_id=?',id)})},
 erase(id){this.disable(id);run('DELETE FROM calendar_receipts WHERE chat_id=?',id)},
 due(now=Date.now()){return all('SELECT * FROM calendar_subscriptions WHERE next_at<=? ORDER BY next_at LIMIT 100',now)},
 claimDue(row,now=Date.now()){return txn(()=>{const fresh=get('SELECT * FROM calendar_subscriptions WHERE chat_id=?',row.chat_id);if(!fresh||fresh.manage_hash!==row.manage_hash||fresh.next_at!==row.next_at||fresh.next_at>now)return false;const next=nextCalendarDelivery(fresh.zone,fresh.minute,now);run('UPDATE calendar_subscriptions SET next_at=?,next_date=? WHERE chat_id=?',next.time,next.date,fresh.chat_id);if(now-fresh.next_at>GRACE)return false;return !!run('INSERT OR IGNORE INTO calendar_receipts(chat_id,local_date,claimed_at) VALUES(?,?,?)',fresh.chat_id,fresh.next_date,now).changes;})},
 current(row){return !!get('SELECT 1 FROM calendar_subscriptions WHERE chat_id=? AND manage_hash=? AND zone=? AND minute=?',row.chat_id,row.manage_hash,row.zone,row.minute)},
 cleanup(now=Date.now()){run('DELETE FROM calendar_pending WHERE expires<=?',now);run('DELETE FROM calendar_receipts WHERE claimed_at<=?',now-45*DAY)}
}}

const contactsName='olympus-contacts-v1';
export function olympusContacts(env) {
  return env.OLYMPUS_CONTACTS.get(env.OLYMPUS_CONTACTS.idFromName(contactsName));
}

async function registerTelegramWebhook(bot, website, storage) {
  const url = new URL('api/telegram', website).href;
  const registration = createHmac('sha256', bot.token)
    .update(`olympus-webhook-v1:${url}:${bot.secret}`)
    .digest('hex');
  const key = 'telegram-webhook-registration';
  if (await storage.get(key) === registration) return;

  async function telegram(method, body = {}) {
    const response = await fetch(`https://api.telegram.org/bot${bot.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(`Telegram ${method} failed`);
    return payload.result;
  }

  const profile = await telegram('getMe');
  if (profile.username?.toLowerCase() !== bot.username.toLowerCase()) {
    throw new Error('Olympus token belongs to a different Telegram bot');
  }
  const current = await telegram('getWebhookInfo');
  if (current.url && current.url !== url) {
    throw new Error('Olympus Telegram bot already uses a different webhook');
  }
  const allowedUpdates = ['message', 'callback_query', 'my_chat_member', 'chat_member'];
  await telegram('setWebhook', { url, secret_token: bot.secret, allowed_updates: allowedUpdates });
  const confirmed = await telegram('getWebhookInfo');
  if (confirmed.url !== url || !allowedUpdates.every(type => confirmed.allowed_updates?.includes(type))) {
    throw new Error('Telegram did not confirm the Olympus webhook');
  }
  await storage.put(key, registration);
}

export class OlympusContacts extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    const storage=ctx.storage;
    this.storage=storage;
    this.registrationNextTry=0;
    const db={
      exec(statement) { storage.sql.exec(statement); },
      prepare(statement) {
        return {
          run: (...bindings)=>({changes:storage.sql.exec(statement,...bindings).rowsWritten}),
          get: (...bindings)=>storage.sql.exec(statement,...bindings).toArray()[0],
          all: (...bindings)=>storage.sql.exec(statement,...bindings).toArray(),
        };
      },
    };
    const store=createStore(db,work=>storage.transactionSync(work));
    const token=env.OLYMPUS_TELEGRAM_TOKEN?.trim();
    const webhookSecret=token && (env.OLYMPUS_WEBHOOK_SECRET ||
      createHmac('sha256', token).update('olympus-telegram-webhook-secret-v1').digest('hex'));
    const settings=readSettings({
      SITE_URL:'https://yuliastoyanova.com/olympus/',
      TELEGRAM_BOT:token?'soyuzyolimpa_bot':undefined,
      TELEGRAM_TOKEN:token,
      TELEGRAM_WEBHOOK_SECRET:webhookSecret,
      TELEGRAM_OWNER_ID:env.OLYMPUS_TELEGRAM_OWNER_ID,
    });
    if (settings.bot) settings.bot.enableFollowups=false;
    this.api=createApi(store,settings);
    this.settings=settings;
    this.calendar=null;this.calendarAvailable=false;
    this.calendarRates=new Map();this.calendarUpdates=new Set();this.calendarDelivering=false;
    this.contactStore=store;
    try {
      this.calendar=createDailyCalendar(db,work=>storage.transactionSync(work));
      this.calendarAvailable=!!settings.bot && typeof Astronomy?.MoonPhase==='function' && env.OLYMPUS_CALENDAR_NOTIFICATIONS_ENABLED!=='false';
    } catch { console.error('Calendar initialization unavailable'); }
  }
  async ensureTelegramWebhook() {
    const {bot,website}=this.settings;
    if (!bot || Date.now()<this.registrationNextTry) return;
    this.registrationNextTry=Date.now()+60_000;
    try {
      await registerTelegramWebhook(bot,website,this.storage);
    } catch (error) {
      const expected=/^(?:Telegram (?:getMe|getWebhookInfo|setWebhook) failed|Olympus token belongs to a different Telegram bot|Olympus Telegram bot already uses a different webhook|Telegram did not confirm the Olympus webhook)$/;
      console.error('Olympus Telegram webhook registration:',expected.test(error?.message)?error.message:'runtime or network error');
    }
  }
  async fetch(request) {
    const pathname=new URL(request.url).pathname.slice('/olympus'.length);
    if(pathname.startsWith('/api/calendar/')) {
      try{return await this.calendarHttp(pathname,request)}
      catch {return this.calendarJson({available:false,error:'temporary-error'},503)}
    }
    if(pathname==='/api/telegram'&&request.method==='POST') {
      try {const calendarResponse=await this.calendarWebhook(request);if(calendarResponse)return calendarResponse;}
      catch {console.error('Calendar webhook processing temporarily failed');return this.calendarJson({ok:false},503)}
    }
    if (pathname==='/api/config' && request.method==='GET') {
      this.ctx.waitUntil(this.ensureTelegramWebhook());
    }
    const chunks=request.body ?? [];
    const req={
      method:request.method,
      headers:Object.fromEntries(request.headers),
      socket:{remoteAddress:request.headers.get('cf-connecting-ip')},
      [Symbol.asyncIterator]: async function*() { yield* chunks; },
    };
    let response;
    let status;
    let headers;
    const res={
      writeHead(code,fields) { status=code; headers=fields; },
      end(body) { response=new Response(body,{status,headers}); },
    };
    try {
      await this.api.handle(pathname,req,res);
      return response;
    } catch {
      console.error('Olympus API request failed');
      return Response.json({ok:false},{status:500});
    }
  }

  calendarJson(value,status=200) {
    return Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  }
  async calendarHttp(path,request) {
    const reply=(v,s)=>this.calendarJson(v,s), origin=new URL(request.url).origin, bot=this.settings.bot;
    const available=this.calendarAvailable;
    if(path==='/api/calendar/config'&&request.method==='GET')return reply({available});
    if(request.method!=='POST')return reply({error:'method'},405);
    if(request.headers.get('origin')!==origin||origin!=='https://yuliastoyanova.com')return reply({error:'origin'},403);
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return reply({error:'content-type'},415);
    if(Number(request.headers.get('content-length')||0)>4096)return reply({error:'size'},413);
    const raw=await request.text();if(raw.length>4096)return reply({error:'size'},413);
    let body;try{body=JSON.parse(raw)}catch{return reply({error:'json'},400)}
    if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'json'},400);
    if(!this.calendar)return reply({available:false,error:'not-configured'},503);
    if(path==='/api/calendar/status')return reply({available,...this.calendar.status(body.manage)});
    if(path==='/api/calendar/off')return reply({available,...this.calendar.off(body.manage)});
    if(!available)return reply({available:false,error:'not-configured'},503);
    if(path==='/api/calendar/prepare'){
      const min=Math.floor(Date.now()/60000), ip=request.headers.get('cf-connecting-ip')||'unknown';
      for(const [k,v] of this.calendarRates)if(v.min!==min)this.calendarRates.delete(k);
      const entry=this.calendarRates.get(ip)||{min,count:0};
      if(entry.count>=10||(!this.calendarRates.has(ip)&&this.calendarRates.size>=2000))return reply({error:'rate'},429);
      entry.count++;this.calendarRates.set(ip,entry);
      const item=this.calendar.issue(body.zone,body.minute??540,bot.secret);if(!item)return reply({error:'zone-or-time'},400);
      return reply({available:true,pending:true,url:'https://t.me/'+bot.username+'?start='+item.start,manage:item.manage,expires:item.expires},201);
    }
    if(path==='/api/calendar/update'){const item=this.calendar.update(body.manage,body.zone,body.minute??540);return item?reply({available,...item}):reply({error:'settings'},400)}
    return reply({error:'not-found'},404);
  }
  async calendarCall(method,body) {
    const response=await fetch('https://api.telegram.org/bot'+this.settings.bot.token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    const payload=await response.json();if(!response.ok||!payload.ok){const err=Error('Calendar Telegram request failed');err.code=payload.error_code;throw err;}return payload.result;
  }
  calendarSend(id,text,buttons=[]) {
    return this.calendarCall('sendMessage',{chat_id:id,text,link_preview_options:{is_disabled:true},...(buttons.length?{reply_markup:{inline_keyboard:buttons.map(b=>[b])}}:{})});
  }
  async calendarWebhook(request) {
    const bot=this.settings.bot, header=request.headers.get('x-telegram-bot-api-secret-token');
    if(!bot||typeof header!=='string')return null;
    const actual=Buffer.from(header),expected=Buffer.from(bot.secret);if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
    if(Number(request.headers.get('content-length')||0)>24576)return null;
    let update;try{const raw=await request.clone().text();if(raw.length>24576)return null;update=JSON.parse(raw)}catch{return null}
    if(!Number.isSafeInteger(update?.update_id))return null;
    const membership=update.my_chat_member;
    if(membership?.chat?.type==='private'&&Number.isSafeInteger(membership.chat.id)&&['kicked','left'].includes(membership.new_chat_member?.status)){
      this.calendar?.disable(String(membership.chat.id));
    }
    const m=update.message, cb=update.callback_query, chat=m?.chat??cb?.message?.chat;
    if(chat?.type!=='private'||!Number.isSafeInteger(chat.id)||String((m?.from??cb?.from)?.id)!==String(chat.id))return null;
    const id=String(chat.id), [rawCommand,param]=String(m?.text??'').trim().split(/\s+/,2), callback=String(cb?.data??'');
    const cm=/^(\/[a-z_]+)(?:@([a-z0-9_]+))?$/i.exec(rawCommand);
    const command=cm&&(!cm[2]||cm[2].toLowerCase()===bot.username.toLowerCase())?cm[1].toLowerCase():'';
    if(command==='/stop'){this.calendar?.disable(id);return null;}
    if(command==='/delete'){this.calendar?.erase(id);return null;}
    const special=command==='/calendar_off'||(command==='/start'&&param?.startsWith('cal_'))||callback.startsWith('cal_confirm:');
    if(!special)return null;
    const ok=()=>this.calendarJson({ok:true});
    if(this.contactStore.updated(update.update_id)||this.calendarUpdates.has(update.update_id))return ok();
    this.calendarUpdates.add(update.update_id);
    try{
      let text,buttons=[];
      if(command==='/calendar_off'){
        if(!this.calendar)text='Сервис уведомлений временно недоступен. Повтори /calendar_off чуть позже.';
        else {this.calendar.disable(id);text='Ежедневные уведомления календаря отключены.';}
      } else if(!this.calendarAvailable){text='Подключение календаря пока недоступно.';}
      else if(command==='/start'){
        const p=this.calendar.claim(param,id,bot.secret);
        if(!p)text='Ссылка устарела. Открой настройки календаря и запроси новую.';
        else {const hm=String(Math.floor(p.minute/60)).padStart(2,'0')+':'+String(p.minute%60).padStart(2,'0');text='Получать ежедневное послание «Союзы Олимпа» в '+hm+' ('+p.zone+')? В нем дата, Луна, архетип и рекомендация. Личные записи не передаются. Для доставки сохраняются Telegram ID, часовой пояс, время и отметка отправки до 45 дней; /delete удаляет эти данные. Отключить можно в настройках или командой /calendar_off.';buttons=[{text:'Включить уведомления',callback_data:'cal_confirm:'+param}]}
      } else {
        const p=this.calendar.confirm(callback.slice('cal_confirm:'.length),id,bot.secret);
        text=p?'Уведомления включены. Следующее придет в выбранное местное время. Отключить: /calendar_off.':'Ссылка подтверждения устарела или уже использована.';
      }
      this.contactStore.recordUpdate(update.update_id);
      if(cb?.id)await this.calendarCall('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
      await this.calendarSend(id,text,buttons).catch(()=>{});
      return ok();
    } finally {this.calendarUpdates.delete(update.update_id)}
  }
  async deliverCalendar() {
    if(this.calendarDelivering||!this.calendar)return;this.calendarDelivering=true;
    try{
      this.calendar.cleanup();if(!this.calendarAvailable)return;
      for(const row of this.calendar.due().slice(0,30)){
        let message;
        try{message=dailyCalendarMessage(row)}catch{console.error('Calendar ephemeris failed');continue}
        if(!this.calendar.claimDue(row)||!this.calendar.current(row))continue;
        try{await this.calendarSend(row.chat_id,message,[{text:'Открыть календарь',url:'https://yuliastoyanova.com/calendar/'}]);}
        catch(err){if(err.code===403)this.calendar.disable(row.chat_id);console.error('Calendar delivery failed; will not repeat an uncertain send');}
      }
    } finally {this.calendarDelivering=false}
  }

  async maintain() {
    await this.ensureTelegramWebhook();
    await Promise.allSettled([this.api.maintain(),this.deliverCalendar()]);
  }
}
