import { DurableObject } from 'cloudflare:workers';
import { createStore } from './store.js';
import { createApi } from './api.js';
import { readSettings } from './config.js';

const contactsName='olympus-contacts-v1';
export function olympusContacts(env) {
  return env.OLYMPUS_CONTACTS.get(env.OLYMPUS_CONTACTS.idFromName(contactsName));
}

export class OlympusContacts extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    const storage=ctx.storage;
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
    const enabled=Boolean(env.OLYMPUS_TELEGRAM_TOKEN && env.OLYMPUS_WEBHOOK_SECRET);
    const settings=readSettings({
      SITE_URL:'https://yuliastoyanova.com/olympus/',
      TELEGRAM_BOT:enabled?'soyuzyolimpa_bot':undefined,
      TELEGRAM_TOKEN:enabled?env.OLYMPUS_TELEGRAM_TOKEN:undefined,
      TELEGRAM_WEBHOOK_SECRET:enabled?env.OLYMPUS_WEBHOOK_SECRET:undefined,
      TELEGRAM_OWNER_ID:env.OLYMPUS_TELEGRAM_OWNER_ID,
    });
    if (settings.bot) settings.bot.enableFollowups=false;
    this.api=createApi(store,settings);
  }
  async fetch(request) {
    const pathname=new URL(request.url).pathname.slice('/olympus'.length);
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
    await this.api.maintain();
  }
}
