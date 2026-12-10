import { timingSafeEqual } from 'node:crypto';
import { archetypes, byId } from '../../archetypes.js';
import { reportParts } from '../report.js';
import { createTelegram, miniAppUser } from './telegram.js';

export function createApi(store,settings,transport=fetch) {
  const telegram=settings.bot?createTelegram(settings.bot,store,settings.website,transport,settings.productLinks):null;
  const limits=new Map();
  const demo=!telegram;
  function json(res,status,value={}) {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(value));
  }
  async function body(req,res) {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) {
      json(res,415); return null;
    }
    let size=0;
    const chunks=[];
    for await (const chunk of req) {
      size+=chunk.length;
      if (size>24_576) { json(res,413); return null; }
      chunks.push(chunk);
    }
    try {
      const value=JSON.parse(Buffer.concat(chunks));
      if (value && typeof value==='object' && !Array.isArray(value)) return value;
    } catch {}
    json(res,400); return null;
  }
  function allowed(req) {
    const now=Date.now();
    const key=req.socket.remoteAddress;
    const entry=limits.get(key);
    if (entry && now-entry.start<60_000) return ++entry.count<=300;
    limits.set(key,{start:now,count:1});
    return true;
  }
  function webhookAuth(header) {
    if (!telegram || typeof header!=='string') return false;
    const actual=Buffer.from(header);
    const expected=Buffer.from(settings.bot.secret);
    return actual.length===expected.length && timingSafeEqual(actual,expected);
  }
  async function handle(pathname,req,res) {
  if (pathname==='/api/config' && req.method==='GET') return json(res,200,{
    telegram:!demo, botUrl:settings.bot?`https://t.me/${settings.bot.username}`:'',
    channelUrl:settings.bot?.channel,productLinks:settings.productLinks,legal:settings.legal,
  });
  if (pathname.startsWith('/api/')) {
    if (req.method!=='POST') return json(res,405);
    if (pathname==='/api/telegram') {
      if (!webhookAuth(req.headers['x-telegram-bot-api-secret-token'])) return json(res,403);
      const update=await body(req,res);
      if (!update) return;
      await telegram.process(update);
      return json(res,200,{ok:true});
    }
    if (req.headers['sec-fetch-site']==='cross-site') return json(res,403);
    if (!allowed(req)) return json(res,429);
    const data=await body(req,res);
    if (!data) return;
    if (pathname==='/api/miniapp') {
      if (!telegram) return json(res,503);
      const id=miniAppUser(data.initData,settings.bot.token);
      if (!id) return json(res,401);
      if (!['opened','started','completed'].includes(data.stage)) return json(res,400);
      const matches=data.stage==='completed' ? data.matches ?? [] : [];
      if (data.stage==='completed' && (
        typeof data.attempt!=='string' || !/^[a-f0-9-]{36}$/.test(data.attempt) ||
        (data.archetype!==null && (typeof data.archetype!=='string' || !Object.hasOwn(byId,data.archetype))) ||
        !Array.isArray(matches) || matches.length>3 || matches.some(candidate=>
          typeof candidate!=='string' || candidate===data.archetype || !Object.hasOwn(byId,candidate))
      )) return json(res,400);
      const outcome=await telegram.miniApp(id,data.stage,data.archetype,data.attempt,[...new Set(matches)],data.retry===true);
      return outcome?json(res,200,outcome):json(res,403);
    }
    if (pathname==='/api/results') {
      if (demo) return json(res,503);
      if (data.id!==null && typeof data.id!=='string') return json(res,400);
      const token=store.result(data.id,data.analytics,data.source);
      if (!token) return json(res,400);
      return json(res,201,{url:`https://t.me/${settings.bot.username}?start=${token}`,expires:Date.now()+7*86400000});
    }
    if (pathname==='/api/archetypes') {
      const access=store.guide(data.access);
      if (!access) return json(res,403);
      return json(res,200,{featured:access.archetype,archetypes:archetypes.map(a=>({
        id:a.id,group:a.group,name:a.name,need:a.need,summary:a.summary,parts:reportParts(a),
      }))});
    }
    if (pathname==='/api/events') return json(res,data.consent===true && store.event(data.event,data.detail,data.source)?200:400);
    return json(res,404);
  }
    return json(res,404);
  }
  async function maintain() {
    store.cleanup();
    for (const [key,item] of limits) if (Date.now()-item.start>=60_000) limits.delete(key);
    await telegram?.deliver();
  }
  return {handle,maintain};
}
