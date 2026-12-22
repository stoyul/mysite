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


const memberTokenRe=/^[A-Za-z0-9_-]{43}$/;
const memberLinkRe=/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{16}$/;
const memberEventFields={calendar_opened:'opened_count',test_completed:'test_count',practice_completed:'practice_count',day_goal_marked:'goal_count',book_cta_clicked:'book_count'};
const memberEvents=Object.keys(memberEventFields);
const memberEventIdRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const memberTag=(secret,n)=>createHmac('sha256',secret).update('olympus-member-v1:'+n).digest().subarray(0,12).toString('base64url');
function memberLinkPart(value,secret){if(typeof value!=='string'||!memberLinkRe.test(value)||!secret)return null;const [n,t]=value.split('.');return timingSafeEqual(Buffer.from(t),Buffer.from(memberTag(secret,n)))?n:null}
function validBirth(month,day){return Number.isInteger(month)&&Number.isInteger(day)&&month>=1&&month<=12&&day>=1&&day<=new Date(Date.UTC(2024,month,0)).getUTCDate()}
function nextBirthday(zone,month,day,now=Date.now()){
 const y=parts(zone,now).y;
 for(let i=0;i<=8;i++){const year=y+i,date=String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');const d=new Date(date+'T12:00:00Z');if(Number.isNaN(+d)||d.toISOString().slice(0,10)!==date)continue;const at=localAt(date,540,zone);if(at!==null&&at>now)return {at,date};}
 throw Error('No next birthday');
}
function validMemberName(value){return typeof value==='string'&&value.length<=60&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)}
function createCalendarMembers(db,txn){
 db.exec(`
 CREATE TABLE IF NOT EXISTS calendar_member_links (nonce_hash TEXT PRIMARY KEY,chat_id TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS calendar_member_link_chat ON calendar_member_links(chat_id);
 CREATE TABLE IF NOT EXISTS calendar_members (chat_id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,joined_at INTEGER NOT NULL,last_active INTEGER NOT NULL,name TEXT NOT NULL DEFAULT '',zone TEXT NOT NULL,birthday_month INTEGER,birthday_day INTEGER,birthday_enabled INTEGER NOT NULL DEFAULT 0,birthday_at INTEGER,birthday_date TEXT,opened_count INTEGER NOT NULL DEFAULT 0,test_count INTEGER NOT NULL DEFAULT 0,practice_count INTEGER NOT NULL DEFAULT 0,goal_count INTEGER NOT NULL DEFAULT 0,book_count INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS calendar_member_birthday_due ON calendar_members(birthday_at);
 CREATE TABLE IF NOT EXISTS calendar_member_events (chat_id TEXT NOT NULL,event_hash TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(chat_id,event_hash));
 CREATE INDEX IF NOT EXISTS calendar_member_event_at ON calendar_member_events(chat_id,at);
 CREATE TABLE IF NOT EXISTS calendar_birthday_receipts (chat_id TEXT NOT NULL,year INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(chat_id,year));`);
 const run=(s,...p)=>db.prepare(s).run(...p),get=(s,...p)=>db.prepare(s).get(...p),all=(s,...p)=>db.prepare(s).all(...p);
 const byToken=token=>typeof token==='string'&&memberTokenRe.test(token)?get('SELECT * FROM calendar_members WHERE token_hash=?',digest(token)):null;
 const profile=r=>({name:r.name,zone:r.zone,birthdayEnabled:!!r.birthday_enabled,birthdayMonth:r.birthday_enabled?r.birthday_month:null,birthdayDay:r.birthday_enabled?r.birthday_day:null});
 return {
  issue(id,secret,now=Date.now()){const n=randomBytes(16).toString('base64url');txn(()=>{run('DELETE FROM calendar_member_links WHERE chat_id=?',id);run('INSERT INTO calendar_member_links VALUES(?,?,?)',digest(n),id,now+10*60000)});return n+'.'+memberTag(secret,n)},
  redeem(link,consent,zone,secret,now=Date.now()){const n=memberLinkPart(link,secret);if(!n||consent!==true||!validZone(zone))return null;return txn(()=>{const row=get('SELECT * FROM calendar_member_links WHERE nonce_hash=? AND expires>?',digest(n),now);if(!row)return null;const token=randomBytes(32).toString('base64url'),hash=digest(token),prior=get('SELECT * FROM calendar_members WHERE chat_id=?',row.chat_id);const next=prior?.birthday_enabled?nextBirthday(zone,prior.birthday_month,prior.birthday_day,now):null;run('INSERT INTO calendar_members(chat_id,token_hash,joined_at,last_active,zone) VALUES(?,?,?,?,?) ON CONFLICT(chat_id) DO UPDATE SET token_hash=excluded.token_hash,last_active=excluded.last_active,zone=excluded.zone,birthday_at=?,birthday_date=?',row.chat_id,hash,now,now,zone,next?.at??null,next?.date??null);run('DELETE FROM calendar_member_links WHERE nonce_hash=?',digest(n));return {ok:true,token,profile:profile(get('SELECT * FROM calendar_members WHERE chat_id=?',row.chat_id))};})},
  profile(token){const row=byToken(token);return row?{connected:true,profile:profile(row)}:{connected:false}},
  save(body,now=Date.now()){const row=byToken(body.token);if(!row)return null;const name=body.name===undefined?row.name:body.name;if(!validMemberName(name)||!validZone(body.zone)||typeof body.birthdayEnabled!=='boolean')return false;const enabled=body.birthdayEnabled,month=enabled?body.birthdayMonth:null,day=enabled?body.birthdayDay:null;if(enabled&&!validBirth(month,day))return false;const next=enabled?nextBirthday(body.zone,month,day,now):null;run('UPDATE calendar_members SET name=?,zone=?,birthday_enabled=?,birthday_month=?,birthday_day=?,birthday_at=?,birthday_date=?,last_active=? WHERE chat_id=? AND token_hash=?',name.trim(),body.zone,enabled?1:0,month,day,next?.at??null,next?.date??null,now,row.chat_id,row.token_hash);return this.profile(body.token)},
  event(token,event,eventId,now=Date.now()){
   if(!Object.hasOwn(memberEventFields,event)||typeof eventId!=='string'||!memberEventIdRe.test(eventId))return {error:'invalid-event'};
   const row=byToken(token);if(!row)return {error:'not-connected'};
   return txn(()=>{const eventHash=digest(eventId.toLowerCase());if(get('SELECT 1 FROM calendar_member_events WHERE chat_id=? AND event_hash=?',row.chat_id,eventHash))return {ok:true,duplicate:true};
    const rate=get('SELECT COUNT(*) AS n FROM calendar_member_events WHERE chat_id=? AND at>?',row.chat_id,now-DAY)?.n??0;
    if(rate>=250)return {error:'rate'};
    run('INSERT INTO calendar_member_events VALUES(?,?,?)',row.chat_id,eventHash,now);
    const field=memberEventFields[event];run('UPDATE calendar_members SET '+field+'='+field+'+1,last_active=? WHERE chat_id=? AND token_hash=?',now,row.chat_id,row.token_hash);return {ok:true};
   });
  },
  birthdayOff(id){run('UPDATE calendar_members SET birthday_enabled=0,birthday_month=NULL,birthday_day=NULL,birthday_at=NULL,birthday_date=NULL WHERE chat_id=?',id)},
  erase(id){txn(()=>{run('DELETE FROM calendar_member_links WHERE chat_id=?',id);run('DELETE FROM calendar_members WHERE chat_id=?',id);run('DELETE FROM calendar_member_events WHERE chat_id=?',id);run('DELETE FROM calendar_birthday_receipts WHERE chat_id=?',id)})},
  disconnect(token){const row=byToken(token);if(row)this.erase(row.chat_id);return {connected:false}},
  due(now=Date.now()){return all('SELECT chat_id,token_hash,name,zone,birthday_at,birthday_date,birthday_enabled FROM calendar_members WHERE birthday_enabled=1 AND birthday_at<=? ORDER BY birthday_at LIMIT 30',now)},
  claimBirthday(row,now=Date.now()){return txn(()=>{const fresh=get('SELECT * FROM calendar_members WHERE chat_id=?',row.chat_id);if(!fresh||!fresh.birthday_enabled||fresh.birthday_at!==row.birthday_at||fresh.token_hash!==row.token_hash||fresh.birthday_at>now)return null;const next=nextBirthday(fresh.zone,fresh.birthday_month,fresh.birthday_day,now);run('UPDATE calendar_members SET birthday_at=?,birthday_date=? WHERE chat_id=?',next.at,next.date,fresh.chat_id);if(now-fresh.birthday_at>GRACE)return null;const year=Number(fresh.birthday_date.slice(0,4));if(!run('INSERT OR IGNORE INTO calendar_birthday_receipts VALUES(?,?,?)',fresh.chat_id,year,now).changes)return null;return {chat_id:fresh.chat_id,name:fresh.name,token_hash:fresh.token_hash,zone:fresh.zone,birthday_month:fresh.birthday_month,birthday_day:fresh.birthday_day}})},
  currentBirthday(row){return !!get('SELECT 1 FROM calendar_members WHERE chat_id=? AND token_hash=? AND birthday_enabled=1 AND zone=? AND birthday_month=? AND birthday_day=?',row.chat_id,row.token_hash,row.zone,row.birthday_month,row.birthday_day)},
  summary(now=Date.now()){let daily=null;try{daily=get('SELECT COUNT(*) AS n FROM calendar_subscriptions').n}catch{};return {...get(`SELECT COUNT(*) AS joined,COALESCE(SUM(last_active>?),0) AS active,COALESCE(SUM(CASE WHEN test_count>0 OR EXISTS(SELECT 1 FROM contacts c WHERE c.id=m.chat_id AND c.completed IS NOT NULL) THEN 1 ELSE 0 END),0) AS tested,COALESCE(SUM(test_count),0) AS tests,COALESCE(SUM(opened_count),0) AS opened,COALESCE(SUM(practice_count),0) AS practices,COALESCE(SUM(goal_count),0) AS goals,COALESCE(SUM(book_count),0) AS books,COALESCE(SUM(birthday_enabled),0) AS birthdays FROM calendar_members m`,now-30*DAY),daily}},
  adminPage(page,size=8){const total=get('SELECT COUNT(*) n FROM calendar_members').n,pages=Math.max(1,Math.ceil(total/size)),current=Math.min(pages,Math.max(1,Number(page)||1));let rows;const select=`SELECT m.chat_id,m.name,m.joined_at,m.last_active,m.opened_count,m.test_count,m.practice_count,m.goal_count,m.book_count,m.birthday_enabled,EXISTS(SELECT 1 FROM contacts c WHERE c.id=m.chat_id AND c.completed IS NOT NULL) AS bot_test,`;const tail=` FROM calendar_members m ORDER BY m.last_active DESC,m.joined_at DESC LIMIT ? OFFSET ?`;try{rows=all(select+'EXISTS(SELECT 1 FROM calendar_subscriptions n WHERE n.chat_id=m.chat_id) AS daily'+tail,size,(current-1)*size)}catch{rows=all(select+'NULL AS daily'+tail,size,(current-1)*size)}return {total,pages,current,rows}},
  cleanup(now=Date.now()){run('DELETE FROM calendar_member_links WHERE expires<=?',now);run('DELETE FROM calendar_member_events WHERE at<?',now-45*DAY);run('DELETE FROM calendar_birthday_receipts WHERE at<?',now-2*366*DAY)}
 };
}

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
    this.members=null;this.memberAvailable=false;this.memberAfterUpdates=new Set();this.memberBirthdayRunning=false;
    try{
      this.members=createCalendarMembers(db,work=>storage.transactionSync(work));
      this.memberAvailable=!!settings.bot&&env.OLYMPUS_MEMBER_ENABLED!=='false';
    }catch{console.error('Calendar membership initialization unavailable');}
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
    let memberPlan=null;
    if(pathname.startsWith('/api/calendar/member/')){
      try{return await this.memberHttp(pathname,request)}
      catch{return this.calendarJson({available:false,error:'temporary-error'},503)}
    }
    if(pathname.startsWith('/api/calendar/')) {
      try{return await this.calendarHttp(pathname,request)}
      catch {return this.calendarJson({available:false,error:'temporary-error'},503)}
    }
    if(pathname==='/api/telegram'&&request.method==='POST') {
      try {const calendarResponse=await this.calendarWebhook(request);if(calendarResponse)return calendarResponse;}
      catch {console.error('Calendar webhook processing temporarily failed');return this.calendarJson({ok:false},503)}
      try{memberPlan=await this.memberAfterPlan(request)}catch{console.error('Calendar invitation planning unavailable')}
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
      if(response?.ok&&memberPlan)await this.memberAfterRun(memberPlan).catch(()=>{});
      return response;
    } catch {
      console.error('Olympus API request failed');
      return Response.json({ok:false},{status:500});
    } finally { if(memberPlan)this.memberAfterUpdates.delete(memberPlan.updateId); }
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
      this.members?.erase(String(membership.chat.id));
    }
    const m=update.message, cb=update.callback_query, chat=m?.chat??cb?.message?.chat;
    if(chat?.type!=='private'||!Number.isSafeInteger(chat.id)||String((m?.from??cb?.from)?.id)!==String(chat.id))return null;
    const id=String(chat.id), [rawCommand,param]=String(m?.text??'').trim().split(/\s+/,2), callback=String(cb?.data??'');
    const cm=/^(\/[a-z_]+)(?:@([a-z0-9_]+))?$/i.exec(rawCommand);
    const command=cm&&(!cm[2]||cm[2].toLowerCase()===bot.username.toLowerCase())?cm[1].toLowerCase():'';
    if(command==='/stop'){this.calendar?.disable(id);this.members?.erase(id);return null;}
    if(command==='/delete'){this.calendar?.erase(id);this.members?.erase(id);return null;}
    const memberResponse=await this.memberSpecial(update,id,command,param,callback);if(memberResponse)return memberResponse;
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


  memberInviteText() {
    return 'Добро пожаловать в «Союзы Олимпа»! ✨ Выбери календарь, который тебе подходит. Здесь можно узнавать архетип дня, смотреть на Луну, ставить цели и находить практики. Это бесплатно. Личные даты и подключение Telegram необязательны.';
  }
  memberInviteButtons(){return [
    {text:'Женский календарь',callback_data:'member_view:woman'},
    {text:'Мужской календарь',callback_data:'member_view:man'}
  ]}
  memberIsOwner(id){const owner=this.settings.bot?.ownerId;return typeof owner==='string'&&/^[1-9][0-9]{0,15}$/.test(owner)&&id===owner;}
  async memberHttp(path,request){
    const reply=(v,s)=>this.calendarJson(v,s), available=this.memberAvailable,origin=new URL(request.url).origin;
    if(path==='/api/calendar/member/config'&&request.method==='GET')return reply({available,linkTtl:600,events:memberEvents,connectUrl:'https://t.me/soyuzyolimpa_bot?start=member'});
    if(request.method!=='POST')return reply({error:'method'},405);
    if(request.headers.get('origin')!==origin||origin!=='https://yuliastoyanova.com')return reply({error:'origin'},403);
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return reply({error:'content-type'},415);
    if(Number(request.headers.get('content-length')||0)>4096)return reply({error:'size'},413);
    const raw=await request.text();if(raw.length>4096)return reply({error:'size'},413);
    let body;try{body=JSON.parse(raw)}catch{return reply({error:'json'},400)}
    if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'json'},400);
    if(!this.members)return reply({available:false,error:'not-configured'},503);
    const which=path.slice('/api/calendar/member/'.length);
    const fields={redeem:['link','consent','zone'],profile:['token'],save:['token','name','zone','birthdayEnabled','birthdayMonth','birthdayDay'],event:['token','event','eventId'],disconnect:['token']};
    if(!Object.hasOwn(fields,which))return reply({error:'not-found'},404);
    if(Object.keys(body).some(k=>!fields[which].includes(k)))return reply({error:'unexpected-fields'},400);
    if(which==='profile')return reply(this.members.profile(body.token));
    if(which==='disconnect')return reply(this.members.disconnect(body.token));
    if(!available)return reply({available:false,error:'not-configured'},503);
    if(which==='redeem'){
      if(body.consent!==true||!validZone(body.zone))return reply({error:'consent-or-zone'},400);
      const item=this.members.redeem(body.link,body.consent,body.zone,this.settings.bot.secret);
      return item?reply(item,201):reply({error:'expired-link'},403);
    }
    if(which==='save'){const item=this.members.save(body);return item===null?reply({error:'not-connected'},401):item===false?reply({error:'settings'},400):reply(item)}
    if(which==='event'){const item=this.members.event(body.token,body.event,body.eventId);return item.ok?reply(item):reply(item,item.error==='rate'?429:item.error==='not-connected'?401:400)}
    return reply({error:'not-found'},404);
  }
  async memberPanel(id,page=1){
    if(!this.memberIsOwner(id))return;
    if(!this.members){await this.calendarSend(id,'Статистика календаря пока недоступна.').catch(()=>{});return}
    const s=this.members.summary(),p=this.members.adminPage(page),date=ms=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(ms));
    const summary=['СОЮЗЫ ОЛИМПА · Календарь','Подключились с согласием: '+s.joined,'Активны за 30 дней: '+s.active,'Прошли тест (бот или календарь): '+s.tested,'Прохождений теста в календаре: '+s.tests,'Открытий календаря: '+s.opened,'Завершенных практик: '+s.practices,'Отмеченных целей: '+s.goals,'Кликов по книгам: '+s.books,'Подписаны на ежедневные уведомления: '+(s.daily===null?'недоступно':s.daily),'Подписаны на поздравления: '+s.birthdays,'','Участники · '+p.current+'/'+p.pages];
    for(const row of p.rows)summary.push((row.name||'Без имени')+' · ID '+row.chat_id+'\nПодключение '+date(row.joined_at)+' · активность '+date(row.last_active)+'\nТест: '+(row.bot_test||row.test_count?'да':'нет')+' · календарь '+row.opened_count+' · практики '+row.practice_count+' · цели '+row.goal_count+' · книги '+row.book_count+'\nУтренние уведомления: '+(row.daily===null?'недоступно':row.daily?'да':'нет'));
    if(!p.rows.length)summary.push('Пока нет согласившихся участников.');
    const buttons=[];if(p.current>1)buttons.push({text:'‹ Назад',callback_data:'member_users:'+String(p.current-1)});if(p.current<p.pages)buttons.push({text:'Дальше ›',callback_data:'member_users:'+String(p.current+1)});
    await this.calendarSend(id,summary.join('\n\n'),buttons).catch(()=>{});
  }
  async memberSpecial(update,id,command,param,callback){
    const cb=update.callback_query,ok=()=>this.calendarJson({ok:true});
    const requested=command==='/calendar'||(command==='/start'&&param==='member')||command==='/calendar_users'||command==='/birthday_off'||command==='/calendar_disconnect'||callback.startsWith('member_view:')||callback.startsWith('member_users:');
    if(!requested)return null;
    if(this.contactStore.updated(update.update_id)||this.calendarUpdates.has(update.update_id))return ok();
    this.calendarUpdates.add(update.update_id);
    try {
      if(command==='/calendar_users'||callback.startsWith('member_users:')){
        this.contactStore.recordUpdate(update.update_id);
        if(cb?.id)await this.calendarCall('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
        if(this.memberIsOwner(id)){
          const wanted=command==='/calendar_users'?param:callback.slice('member_users:'.length);
          await this.memberPanel(id,/^[1-9][0-9]{0,5}$/.test(wanted||'')?Number(wanted):1);
        }
        return ok();
      }
      let text,buttons=[];
      if(command==='/birthday_off'){
        if(this.members){this.members.birthdayOff(id);text='Поздравления с днем рождения отключены.';}
        else text='Настройки сейчас недоступны. Повтори /birthday_off позднее.';
      } else if(command==='/calendar_disconnect'){
        if(this.members){this.members.erase(id);text='Связь с календарем, профиль, поздравления и статистика удалены. Ежедневные уведомления можно отключить отдельно: /calendar_off.';}
        else text='Настройки сейчас недоступны. Повтори /calendar_disconnect позднее.';
      } else if(callback.startsWith('member_view:')){
        const view=callback.slice('member_view:'.length);
        if(!['woman','man'].includes(view)){this.contactStore.recordUpdate(update.update_id);if(cb?.id)await this.calendarCall('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});return ok();}
        const link=this.memberAvailable?this.members.issue(id,this.settings.bot.secret):null;
        const url=LINK+'#today?'+(link?'olympus_link='+encodeURIComponent(link)+'&':'')+'view='+view;
        text=(view==='woman'?'Женский календарь':'Мужской календарь')+' готов. Открой и пользуйся бесплатно. '+(link?'При желании подключи профиль с согласия прямо на сайте. Личная ссылка действует 10 минут, не пересылай ее; после этого можно запросить новую командой /calendar.':'Календарь работает без регистрации.');
        buttons=[{text:'Открыть календарь',url}];
      } else {text=this.memberInviteText();buttons=this.memberInviteButtons();}
      this.contactStore.recordUpdate(update.update_id);
      if(cb?.id)await this.calendarCall('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
      await this.calendarSend(id,text,buttons).catch(()=>{});
      return ok();
    } finally {this.calendarUpdates.delete(update.update_id)}
  }
  async memberAfterPlan(request){
    const bot=this.settings.bot,header=request.headers.get('x-telegram-bot-api-secret-token');
    if(!bot||typeof header!=='string')return null;
    const actual=Buffer.from(header),expected=Buffer.from(bot.secret);if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
    if(Number(request.headers.get('content-length')||0)>24576)return null;
    let update;try{const raw=await request.clone().text();if(raw.length>24576)return null;update=JSON.parse(raw)}catch{return null}
    if(!Number.isSafeInteger(update?.update_id)||this.contactStore.updated(update.update_id)||this.memberAfterUpdates.has(update.update_id))return null;
    const m=update.message,chat=m?.chat;
    if(chat?.type!=='private'||!Number.isSafeInteger(chat.id)||String(m?.from?.id)!==String(chat.id))return null;
    const id=String(chat.id),[command,param]=String(m.text??'').trim().split(/\s+/,2);
    const kind=command==='/start'&&!param?'invite':command==='/users'&&this.memberIsOwner(id)?'admin':null;
    if(!kind)return null;
    this.memberAfterUpdates.add(update.update_id);return {kind,id,updateId:update.update_id};
  }
  async memberAfterRun(plan){
    if(!plan)return;
    if(plan.kind==='invite')await this.calendarSend(plan.id,this.memberInviteText(),this.memberInviteButtons()).catch(()=>{});
    else if(plan.kind==='admin')await this.memberPanel(plan.id,1).catch(()=>{});
  }
  async deliverBirthdays(){
    if(!this.members||this.memberBirthdayRunning)return;this.memberBirthdayRunning=true;
    try{
      this.members.cleanup();
      if(!this.memberAvailable)return;
      for(const row of this.members.due()){
        const item=this.members.claimBirthday(row);
        if(!item||!this.members.currentBirthday(item))continue;
        const text=(item.name?item.name+', с днем рождения!':'С днем рождения!')+' 🎉\n\nЖелаю, чтобы новый год твоей жизни был наполнен радостью, смелыми решениями и возможностью выбирать то, что действительно важно тебе.\n\nС теплом, «Союзы Олимпа».\nОтключить поздравления: /birthday_off';
        try{await this.calendarSend(item.chat_id,text,[{text:'Открыть календарь',url:LINK}])}
        catch(err){if(err.code===403){this.members.erase(item.chat_id);this.calendar?.disable(item.chat_id);}console.error('Birthday delivery failed; will not repeat an uncertain send');}
      }
    } finally{this.memberBirthdayRunning=false}
  }

  async maintain() {
    await this.ensureTelegramWebhook();
    await Promise.allSettled([this.api.maintain(),this.deliverCalendar(),this.deliverBirthdays()]);
  }
}
