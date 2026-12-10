import { createHash, randomBytes } from 'node:crypto';
import { byId } from '../../archetypes.js';
import { products } from '../../content.js';

export const day = 86_400_000;
const eventSchema = {
  landing_view:{},test_started:{},profile_selected:{group:v=>['f','m'].includes(v)},
  question_answered:{number:v=>Number.isInteger(v)&&v>=1&&v<=10},
  insight_viewed:{number:v=>[2,4,6].includes(v)},
  test_completed:{count:v=>Number.isInteger(v)&&v>=7&&v<=10},
  result_viewed:{},telegram_clicked:{},bot_started:{},channel_subscribed:{},report_received:{},
  product_viewed:{product:v=>products.some(p=>p.id===v)},purchase_completed:{},
};
const serverOnly = new Set(['bot_started','channel_subscribed','report_received','purchase_completed']);
const fields = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'];
export function sanitizeCampaign(input) {
  return Object.fromEntries(fields.flatMap(key=>{
    const value=input?.[key];
    return typeof value==='string' && /^[\p{L}\p{N}_.+ -]{1,80}$/u.test(value) ? [[key,value]] : [];
  }));
}
function digest(token) { return createHash('sha256').update(token).digest('hex'); }
export function activeMember(member) {
  return ['creator','administrator','member'].includes(member?.status) ||
    (member?.status==='restricted' && member.is_member===true);
}

export function createStore(db,transactionSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS results (
      hash TEXT PRIMARY KEY, archetype TEXT NOT NULL, expires INTEGER NOT NULL,
      claimed TEXT, analytics INTEGER NOT NULL, campaign TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY, archetype TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0,
      reported INTEGER NOT NULL DEFAULT 0, opted INTEGER NOT NULL DEFAULT 0,
      step INTEGER NOT NULL DEFAULT 0, anchor INTEGER, due INTEGER, updated INTEGER NOT NULL,
      analytics INTEGER NOT NULL, campaign TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guide_access (
      hash TEXT PRIMARY KEY, chat TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS guide_chat ON guide_access(chat);
    CREATE INDEX IF NOT EXISTS due_chats ON chats(due);
    CREATE TABLE IF NOT EXISTS events (event TEXT NOT NULL, detail TEXT NOT NULL, campaign TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL,
      registered INTEGER NOT NULL, opened INTEGER, started INTEGER, completed INTEGER,
      stopped INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0,
      subscribed INTEGER, archetype TEXT, matches TEXT, attempt TEXT, delivery TEXT, next_try INTEGER
    );
    CREATE TABLE IF NOT EXISTS contact_result_history (
      sequence INTEGER PRIMARY KEY, contact TEXT NOT NULL, attempt TEXT,
      archetype TEXT, matches TEXT NOT NULL,
      UNIQUE (contact, attempt)
    );
    CREATE INDEX IF NOT EXISTS contact_result_history_recent ON contact_result_history(contact, sequence DESC);
    CREATE TABLE IF NOT EXISTS completed_attempts (
      contact TEXT NOT NULL, attempt TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (contact, attempt)
    );
  `);
  const sql = (s,...parameters)=>db.prepare(s).run(...parameters);
  const get = (s,...parameters)=>db.prepare(s).get(...parameters);
  return {
    db,
    registerContact(id,user) {
      const name=[user?.first_name,user?.last_name].filter(value=>typeof value==='string').join(' ')
        .replace(/[\r\n\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,100);
      const username=/^[A-Za-z0-9_]{1,32}$/.test(user?.username ?? '') ? user.username : '';
      sql(`INSERT INTO contacts(id,name,username,registered) VALUES(?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,username=excluded.username,blocked=0`,
        id,name,username,Date.now());
    },
    contact(id) { return get('SELECT * FROM contacts WHERE id=?',id); },
    contactProgress(id,stage) {
      const now=Date.now();
      if (stage==='opened') sql('UPDATE contacts SET opened=COALESCE(opened,?) WHERE id=?',now,id);
      if (stage==='started') sql('UPDATE contacts SET opened=COALESCE(opened,?),started=COALESCE(started,?) WHERE id=?',now,now,id);
    },
    contactCompleted(id,archetype,attempt=null,matches=[],websiteResult=null) {
      const now=Date.now();
      const historyAttempt=attempt ?? (websiteResult ? 'web:'+websiteResult : null);
      const outcome=archetype || null;
      const candidates=JSON.stringify(matches);
      transactionSync(()=>{
        const contact=get('SELECT completed,archetype,matches,attempt FROM contacts WHERE id=?',id);
        if (!contact) return;
        if (historyAttempt && !sql('INSERT OR IGNORE INTO completed_attempts VALUES(?,?,?)',id,historyAttempt,now).changes) return;
        if (contact.completed!==null && !get('SELECT 1 FROM contact_result_history WHERE contact=? LIMIT 1',id)) {
          sql('INSERT INTO contact_result_history(contact,attempt,archetype,matches) VALUES(?,?,?,?)',
            id,contact.attempt,contact.archetype || null,contact.matches ?? '[]');
        }
        if (!sql('INSERT OR IGNORE INTO contact_result_history(contact,attempt,archetype,matches) VALUES(?,?,?,?)',
          id,historyAttempt,outcome,candidates).changes) return;
        sql(`DELETE FROM contact_result_history WHERE contact=? AND sequence NOT IN (
          SELECT sequence FROM contact_result_history WHERE contact=? ORDER BY sequence DESC LIMIT 3
        )`,id,id);
        if (attempt) {
          sql(`UPDATE contacts SET opened=COALESCE(opened,?),started=COALESCE(started,?),
            completed=?,archetype=?,matches=?,attempt=?,delivery='pending',next_try=? WHERE id=?`,
          now,now,now,outcome,candidates,attempt,now,id);
        } else {
          sql('UPDATE contacts SET completed=COALESCE(completed,?),archetype=? WHERE id=? AND attempt IS NULL',now,outcome,id);
        }
      });
    },
    pendingResults() {
      return db.prepare("SELECT id FROM contacts WHERE delivery='pending' AND blocked=0 AND next_try<=? LIMIT 50").all(Date.now());
    },
    resultDelivery(id,attempt,status,nextTry=null) {
      sql('UPDATE contacts SET delivery=?,next_try=? WHERE id=? AND attempt=?',status,nextTry,id,attempt);
    },
    contactBlocked(id,blocked) { sql('UPDATE contacts SET blocked=? WHERE id=?',Number(blocked),id); },
    contactStopped(id,stopped) { sql('UPDATE contacts SET stopped=? WHERE id=?',Number(stopped),id); },
    contactSubscribed(id,subscribed,wasSubscribed=false) {
      sql(`UPDATE contacts SET subscribed=CASE WHEN ? THEN 1
        WHEN ? OR subscribed IN (1,2) THEN 2 ELSE 0 END WHERE id=?`,
      Number(subscribed),Number(wasSubscribed),id);
    },
    saveInitialSubscription(id,subscribed) {
      sql('UPDATE contacts SET subscribed=? WHERE id=? AND subscribed IS NULL',Number(subscribed),id);
      return get('SELECT subscribed FROM contacts WHERE id=?',id)?.subscribed ?? null;
    },
    contacts(page,size) {
      const total=get('SELECT COUNT(*) AS count FROM contacts').count;
      const pages=Math.max(1,Math.ceil(total/size));
      const current=Math.min(page,pages);
      const users=db.prepare('SELECT * FROM contacts ORDER BY registered DESC,id DESC LIMIT ? OFFSET ?').all(size,(current-1)*size);
      const recent=db.prepare('SELECT archetype FROM contact_result_history WHERE contact=? ORDER BY sequence DESC LIMIT 3');
      for (const user of users) {
        const attempts=recent.all(user.id);
        user.resultHistory=attempts.length ? attempts.reverse().map(row=>row.archetype)
          : user.completed!==null ? [user.archetype] : [];
      }
      return {total,pages,current,users};
    },
    result(id, analytics, source) {
      if (id!==null && !Object.hasOwn(byId,id)) return null;
      const token=randomBytes(24).toString('base64url');
      sql('INSERT INTO results VALUES(?,?,?,NULL,?,?)',digest(token),id ?? '',Date.now()+7*day,
        Number(analytics===true),JSON.stringify(analytics===true?sanitizeCampaign(source):{}));
      return token;
    },
    claim(token, chat) {
      if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
      const now=Date.now();
      const result=get(`UPDATE results SET claimed=? WHERE hash=? AND expires>? AND
        (claimed IS NULL OR claimed=?) RETURNING *`,chat,digest(token),now,chat);
      if (!result) return null;
      sql(`INSERT INTO chats(id,archetype,updated,analytics,campaign) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET archetype=excluded.archetype, verified=0, reported=0,
        opted=0, step=0, anchor=NULL, due=NULL, updated=excluded.updated, analytics=excluded.analytics,
        campaign=excluded.campaign WHERE chats.archetype<>excluded.archetype`,
        chat,result.archetype,now,result.analytics,result.campaign);
      return result;
    },
    chat(id) { return get('SELECT * FROM chats WHERE id=?',id); },
    verify(id) { sql('UPDATE chats SET verified=1, updated=? WHERE id=?',Date.now(),id); },
    revokeGuide(id) {
      sql('UPDATE chats SET verified=0 WHERE id=?',id);
      sql('DELETE FROM guide_access WHERE chat=?',id);
    },
    guideToken(id) {
      const token=randomBytes(24).toString('base64url');
      sql('INSERT INTO guide_access VALUES(?,?,?)',digest(token),id,Date.now()+7*day);
      return token;
    },
    guide(access) {
      if (typeof access!=='string' || !/^[A-Za-z0-9_-]{32}$/.test(access)) return null;
      return get(`SELECT chats.archetype FROM guide_access
        JOIN chats ON chats.id=guide_access.chat AND chats.verified=1
        WHERE hash=? AND expires>?`,digest(access),Date.now()) ?? null;
    },
    report(id) { sql('UPDATE chats SET reported=1, updated=? WHERE id=?',Date.now(),id); },
    optIn(id) {
      const now=Date.now();
      sql(`UPDATE chats SET opted=1, anchor=?, due=?, updated=?
        WHERE id=? AND archetype<>'' AND reported=1 AND opted=0 AND step=0`,now,now,now,id);
    },
    optOut(id) { sql('UPDATE chats SET opted=0, due=NULL, updated=? WHERE id=?',Date.now(),id); },
    erase(id) {
      sql('DELETE FROM completed_attempts WHERE contact=?',id);
      sql('DELETE FROM contact_result_history WHERE contact=?',id);
      sql('DELETE FROM contacts WHERE id=?',id);
      sql('DELETE FROM guide_access WHERE chat=?',id);
      sql('DELETE FROM chats WHERE id=?',id);
      sql('DELETE FROM results WHERE claimed=?',id);
    },
    pending() { return db.prepare('SELECT * FROM chats WHERE opted=1 AND due<=? ORDER BY due LIMIT 100').all(Date.now()); },
    advance(chat,nextDay) {
      sql(`UPDATE chats SET step=step+1, due=?, updated=? WHERE id=? AND opted=1 AND step=? AND anchor=?`,
        nextDay===undefined?null:chat.anchor+nextDay*day,Date.now(),chat.id,chat.step,chat.anchor);
    },
    defer(chat,error) {
      const delay = Math.min(3600,Math.max(60,error.retryAfter ?? 60))*1000;
      sql('UPDATE chats SET due=? WHERE id=? AND opted=1 AND step=? AND anchor=?',
        Date.now()+delay,chat.id,chat.step,chat.anchor);
    },
    updated(id) { return Boolean(get('SELECT id FROM updates WHERE id=?',id)); },
    recordUpdate(id) { sql('INSERT OR IGNORE INTO updates VALUES(?,?)',id,Date.now()); },
    event(name,detail,source,internal=false) {
      if (!Object.hasOwn(eventSchema,name)||(!internal&&serverOnly.has(name))) return false;
      const schema=eventSchema[name];
      const pairs=Object.entries(schema).map(([key,test])=>[key,detail?.[key],test]);
      if (pairs.some(([,value,test])=>!test(value))) return false;
      sql('INSERT INTO events VALUES(?,?,?,?)',name,JSON.stringify(Object.fromEntries(pairs.map(([key,value])=>[key,value]))),
        JSON.stringify(sanitizeCampaign(source)),Date.now());
      return true;
    },
    cleanup() {
      const now=Date.now();
      sql('DELETE FROM results WHERE expires<=?',now);
      sql('DELETE FROM guide_access WHERE expires<=?',now);
      sql('DELETE FROM updates WHERE at<=?',now-7*day);
      sql('DELETE FROM completed_attempts WHERE at<=?',now-7*day);
      sql('DELETE FROM chats WHERE updated<=?',now-30*day);
      sql('DELETE FROM events WHERE at<=?',now-90*day);
    },
  };
}
