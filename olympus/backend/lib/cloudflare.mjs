import { createHmac } from 'node:crypto';
import { DurableObject } from 'cloudflare:workers';
import { createStore } from './store.js';
import { createApi } from './api.js';
import { readSettings } from './config.js';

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
  async maintain() {
    await this.ensureTelegramWebhook();
    await this.api.maintain();
  }
}
