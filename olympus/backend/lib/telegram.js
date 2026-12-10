import { productDestination } from '../../payments.js';
import { byId } from '../../archetypes.js';
import { followups } from '../report.js';
import { products } from '../../content.js';
import { activeMember } from './store.js';
import { createHmac, timingSafeEqual } from 'node:crypto';

export function miniAppUser(raw,token) {
  if (typeof raw!=='string' || raw.length>12_000) return null;
  const params=new URLSearchParams(raw);
  const hash=params.get('hash');
  if (!/^[0-9a-f]{64}$/.test(hash ?? '') || new Set(params.keys()).size!==params.size) return null;
  params.delete('hash');
  params.sort();
  const check=Array.from(params,([key,value])=>key+'='+value).join('\n');
  const secret=createHmac('sha256','WebAppData').update(token).digest();
  const signature=createHmac('sha256',secret).update(check).digest();
  if (!timingSafeEqual(signature,Buffer.from(hash,'hex'))) return null;
  const auth=Number(params.get('auth_date'));
  const now=Math.floor(Date.now()/1000);
  if (!Number.isSafeInteger(auth) || auth<now-86400 || auth>now+60) return null;
  try {
    const user=JSON.parse(params.get('user'));
    return Number.isSafeInteger(user?.id) && user.id>0 ? String(user.id) : null;
  } catch { return null; }
}

export function createTelegram(bot,store,website,transport=fetch,productLinks={}) {
  const locks=new Map();
  function serialize(id,work) {
    const previous=locks.get(id) ?? Promise.resolve();
    const next=previous.catch(()=>{}).then(work);
    locks.set(id,next);
    return next.finally(()=>{ if (locks.get(id)===next) locks.delete(id); });
  }
  async function call(method,body) {
    const response=await transport(`https://api.telegram.org/bot${bot.token}/${method}`,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      signal:AbortSignal.timeout(8_000),
    });
    const data=await response.json();
    if (!response.ok || !data.ok) {
      const error=Error(`Telegram ${method} failed (${response.status})`);
      error.code=data.error_code;
      error.retryAfter=data.parameters?.retry_after;
      throw error;
    }
    return data.result;
  }
  const send = (chat_id,text,buttons=[]) => call('sendMessage',{
    chat_id,text,link_preview_options:{is_disabled:true},
    ...(buttons.length ? {reply_markup:{inline_keyboard:buttons.map(button=>[button])}} : {}),
  });
  const join = id=>send(id,'Подпишись на канал проекта, вернись сюда и нажми «Проверить подписку». Я открою все 17 описаний.',[
    {text:'Подписаться на канал',url:bot.channel},{text:'Проверить подписку',callback_data:'verify'},
  ]);
  const launch={text:'Пройти тест',web_app:{url:website}};
  const articles=new URL(website);
  articles.searchParams.set('view','gallery');
  const readingButtons=[
    {text:'Смотреть архетипы на сайте',url:articles.href},
    ...(bot.post?[{text:'Разбор в Telegram',url:bot.post}]:[]),
    {text:'Канал «Союзы Олимпа»',url:bot.channel},
  ];
  const welcomePhoto=new URL('art/telegram-welcome.jpg',website).href;
  const welcomeText=[
    'Привет! Я Юлия Стоянова, автор книги «Союзы Олимпа». Я создала этот тест, чтобы через истории богов и богинь было проще узнать себя и понять, что для тебя особенно важно.',
    'Нажми «Пройти тест». Он откроется прямо в Telegram. Выбирай ответы, которые больше похожи на тебя в обычной жизни.',
    'В конце я пришлю сюда твой результат и ссылку на разбор, чтобы к нему можно было вернуться.',
    'Тест бесплатный. Бот сохраняет твой Telegram-контакт, этап и результат. /delete удаляет данные, /stop отключает дополнительные сообщения.',
  ].join('\n\n');
  async function sendWelcome(id,buttons) {
    try {
      await call('sendPhoto',{
        chat_id:id,photo:welcomePhoto,caption:welcomeText,
        reply_markup:{inline_keyboard:buttons.map(button=>[button])},
      });
    } catch (error) {
      if (error.code!==400) throw error;
      await send(id,welcomeText,buttons);
    }
  }
  const isOwner=(id,from)=>id===bot.ownerId && String(from?.id)===id;
  let channelAccess;
  async function canCheckChannelMembership() {
    if (channelAccess?.until>Date.now()) return channelAccess.check;
    const check=(async()=>{
      const profile=await call('getMe',{});
      if (!Number.isSafeInteger(profile?.id)) return null;
      try {
        const member=await call('getChatMember',{chat_id:bot.chat,user_id:profile.id});
        return ['administrator','creator'].includes(member?.status);
      } catch (error) {
        if (error.code===400 || error.code===403) return false;
        throw error;
      }
    })().catch(()=>null);
    channelAccess={until:Date.now()+60_000,check};
    return check;
  }
  async function sendUsers(id,page) {
    const {total,pages,current,users}=store.contacts(page,10);
    const unverified=users.filter(user=>user.subscribed===null);
    const canCheck=unverified.length ? await canCheckChannelMembership() : null;
    if (canCheck) {
      await Promise.allSettled(unverified.map(async user=>{
        const member=await call('getChatMember',{chat_id:bot.chat,user_id:Number(user.id)});
        if (member?.status) user.subscribed=store.saveInitialSubscription(user.id,activeMember(member));
      }));
    }
    const lines=users.map(user=>{
      const stage=user.completed?'✅ тест пройден':user.started?'тест начат':user.opened?'открыл тест':'зарегистрирован';
      const status=user.blocked?'❌ бот заблокирован':user.stopped?'сообщения отключены':'бот доступен';
      const channel=['без подписки на канал','подписан на канал','вышел из канала'][user.subscribed] ?? 'подписка на канал не проверена';
      const results=user.resultHistory.map(archetype=>byId[archetype]?.name ?? 'без ведущего образа');
      const latest=results.at(-1);
      const history=results.length>1 ? '\nПопытки от ранней к новой: '+results.join(' → ') : '';
      const date=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Berlin'}).format(user.registered);
      return `${user.name || 'Без имени'}${user.username?' @'+user.username:''} · ID ${user.id}\n${date} · ${stage}${latest?' ('+latest+')':''} · ${status} · ${channel}${history}`;
    });
    const buttons=[];
    if (current>1) buttons.push({text:'‹ Назад',callback_data:'users:'+String(current-1)});
    if (current<pages) buttons.push({text:'Дальше ›',callback_data:'users:'+String(current+1)});
    if (canCheck===false) lines.push('Для проверки подписки добавь бота в администраторы канала.');
    await send(id,[`Контакты · ${total} всего · ${current}/${pages}`,...lines].join('\n\n'),buttons);
  }
  async function deliverResult(id) {
    const contact=store.contact(id);
    if (contact?.delivery!=='pending' || contact.blocked || contact.next_try>Date.now()) return;
    const archetype=byId[contact.archetype];
    const names=JSON.parse(contact.matches ?? '[]').map(candidate=>byId[candidate].name);
    const comparison=names.length ? `\n\nОбразы для сравнения: ${names.join(', ')}.` : '';
    try {
      await send(id,archetype
        ? `Твой результат · ${archetype.name}\n\n${archetype.summary}\n\nВажная потребность · ${archetype.need}${comparison}`
        : `Тест пройден. Чтобы увидеть, какой образ тебе ближе, прочитай описания архетипов.${comparison}`,
      readingButtons);
      store.resultDelivery(id,contact.attempt,'sent');
    } catch (error) {
      if (error.code===403) store.contactBlocked(id,true);
      else if (error.code===400) store.resultDelivery(id,contact.attempt,'failed');
      else store.resultDelivery(id,contact.attempt,'pending',Date.now()+Math.max(30,error.retryAfter ?? 0)*1000);
    }
  }
  function miniApp(id,stage,archetype,attempt,matches,retry=false) {
    return serialize(id,async()=>{
      const contact=store.contact(id);
      if (!contact || contact.blocked) return null;
      if (stage!=='completed') {
        store.contactProgress(id,stage);
        return {ok:true};
      }
      store.contactCompleted(id,archetype,attempt,matches);
      if (retry && contact.attempt===attempt && contact.delivery==='failed') {
        store.resultDelivery(id,attempt,'pending',Date.now());
      }
      await deliverResult(id);
      const current=store.contact(id);
      return {ok:true,delivery:current.blocked?'blocked':current.attempt===attempt?current.delivery:'superseded'};
    });
  }
  function event(chat,name) {
    if (chat?.analytics) store.event(name,{},JSON.parse(chat.campaign),true);
  }
  async function sendReport(id,chat) {
    const url=new URL(bot.post || website);
    if (!bot.post) {
      url.searchParams.set('view','guide');
      url.hash=new URLSearchParams({access:store.guideToken(id)}).toString();
    }
    const archetype=byId[chat.archetype];
    const buttons=[{text:bot.post?'Открыть пост с разбором':'Читать все 17 описаний',url:url.href}];
    if (archetype && !chat.reported && bot.enableFollowups!==false) {
      buttons.push({text:'Получать 8 сообщений о моем архетипе',callback_data:'opt-in'});
    }
    await send(id,archetype
      ? `Описания открыты. Начни с образа «${archetype.name}», затем сравни его с остальными.`
      : 'Описания открыты. Прочитай все 17 образов и отметь, где узнаешь себя.',buttons);
    if (!chat.reported) {
      store.report(id);
      event(chat,'report_received');
    }
  }
  async function verify(id,chat) {
    const member=await call('getChatMember',{chat_id:bot.chat,user_id:Number(id)});
    store.contactSubscribed(id,activeMember(member));
    if (!activeMember(member)) {
      if (chat.verified) store.revokeGuide(id);
      return join(id);
    }
    await allowGuide(id,chat);
  }
  async function allowGuide(id,chat) {
    if (!chat.verified) {
      store.verify(id);
      event(chat,'channel_subscribed');
    }
    await sendReport(id,chat);
  }
  async function process(update) {
    if (!Number.isSafeInteger(update.update_id)) return;
    if (update.my_chat_member?.chat?.type==='private') {
      const change=update.my_chat_member;
      if (!Number.isSafeInteger(change.chat.id)) return;
      const id=String(change.chat.id);
      return serialize(id,async()=>{
        if (store.updated(update.update_id)) return;
        const blocked=change.new_chat_member?.status==='kicked';
        store.contactBlocked(id,blocked);
        if (blocked) store.optOut(id);
        store.recordUpdate(update.update_id);
      });
    }
    if (update.chat_member) {
      const change=update.chat_member;
      const matchesChannel=bot.chat.startsWith('@')
        ? '@'+change.chat?.username?.toLowerCase()===bot.chat.toLowerCase()
        : String(change.chat?.id)===bot.chat;
      const userId=change.new_chat_member?.user?.id;
      if (!matchesChannel || !Number.isSafeInteger(userId)) return;
      const id=String(userId);
      return serialize(id,async()=>{
        if (store.updated(update.update_id)) return;
        store.contactSubscribed(id,activeMember(change.new_chat_member),activeMember(change.old_chat_member));
        const chat=store.chat(id);
        if (chat && !activeMember(change.new_chat_member)) store.revokeGuide(id);
        else if (chat && !chat.verified && !store.contact(id)?.blocked) await allowGuide(id,chat);
        store.recordUpdate(update.update_id);
      });
    }
    const message=update.message;
    const callback=update.callback_query;
    const chat=message?.chat ?? callback?.message?.chat;
    if (chat?.type!=='private' || !Number.isSafeInteger(chat.id)) return;
    const id=String(chat.id);
    return serialize(id,async()=>{
      if (store.updated(update.update_id)) return;
      if (message) {
        const text=String(message.text??'').trim();
        const [command,param]=text.split(/\s+/,2);
        if (command==='/start') {
          store.registerContact(id,message.from);
          if (param && /^[A-Za-z0-9_-]{32}$/.test(param)) {
            const result=store.claim(param,id);
            if (result) {
              store.contactCompleted(id,result.archetype,null,[],result.hash);
              const current=store.chat(id);
              await verify(id,current);
              event(current,'bot_started');
            } else await send(id,'Ссылка на результат устарела. Здесь можно пройти тест и получить новый результат.',[launch]);
          } else {
            const buttons=[launch,{text:'Перейти в Telegram-канал',url:bot.channel}];
            if (store.chat(id)) buttons.push({text:'Открыть ранее полученный разбор',callback_data:'verify'});
            await sendWelcome(id,buttons);
          }
        } else if (command==='/whoami' && String(message.from?.id)===id) {
          await send(id,`Твой Telegram ID: ${id}`);
        } else if (command==='/users' && isOwner(id,message.from)) {
          await sendUsers(id,/^[1-9]\d{0,6}$/.test(param ?? '')?Number(param):1);
        } else if (command==='/send' && isOwner(id,message.from)) {
          const entry=/^\/send\s+([1-9]\d{0,15})\s+([\s\S]{1,3500})$/.exec(text);
          const sendToContact=async()=>{
            const contact=entry && store.contact(entry[1]);
            if (!contact || contact.blocked || contact.stopped) {
              return send(id,'Для отправки введи /send ID текст. Контакт должен быть в списке и принимать сообщения.');
            }
            try {
              await send(contact.id,entry[2]);
            } catch (error) {
              if (error.code===403) store.contactBlocked(contact.id,true);
              return send(id,'Telegram не принял сообщение.');
            }
            await send(id,'Сообщение отправлено.');
          };
          if (!entry || entry[1]===id) await sendToContact();
          else await serialize(entry[1],sendToContact);
        } else if (command==='/resume') {
          store.contactStopped(id,false);
          await send(id,'Сообщения от автора снова включены.');
        } else if (command==='/stop') {
          store.optOut(id);
          store.contactStopped(id,true);
          await send(id,'Дополнительные сообщения выключены. Тест доступен через /start. Включить сообщения снова можно командой /resume.');
        } else if (command==='/delete') {
          store.erase(id);
          await send(id,'Контакт, результат и настройки сообщений удалены из базы бота.');
        }
      }
      if (callback && callback.from?.id===chat.id) {
        await call('answerCallbackQuery',{callback_query_id:callback.id}).catch(()=>{});
        if (isOwner(id,callback.from) && /^users:[1-9]\d{0,6}$/.test(callback.data ?? '')) {
          await sendUsers(id,Number(callback.data.slice(6)));
        }
        const current=store.chat(id);
        if (callback.data==='verify' && current) await verify(id,current);
        if (callback.data==='opt-in' && bot.enableFollowups!==false && current?.reported && byId[current.archetype]) {
          if (store.contact(id)?.stopped) {
            await send(id,'Сначала включи дополнительные сообщения командой /resume.');
          } else if (current.step>0 && !current.opted) {
            await send(id,'Эта серия уже была запущена. Чтобы получать материалы о другом образе, пройди тест снова.');
          } else {
            store.optIn(id);
            await send(id,'Будет восемь сообщений о твоем образе. В любой момент можешь остановить их командой /stop.');
          }
        }
      }
      store.recordUpdate(update.update_id);
    });
  }
  let checking=false;
  async function deliver() {
    if (checking) return;
    checking=true;
    try {
      for (const {id} of store.pendingResults()) await serialize(id,()=>deliverResult(id));
      const pending=bot.enableFollowups===false ? [] : store.pending();
      for (const upcoming of pending) await serialize(upcoming.id,async()=>{
        const chat=store.chat(upcoming.id);
        if (!chat?.opted || chat.due===null || chat.due>Date.now()) return;
        const entry=followups[chat.step];
        const product=products.find(p=>p.id===entry.product);
        const url=entry.product==='test' ? website : productDestination(product ?? {id:entry.product},productLinks);
        if (entry.product && !url) {
          store.advance(chat,followups[chat.step+1]?.day);
          return;
        }
        try {
          await send(chat.id,entry.text(byId[chat.archetype]),url?[{text:product?.name ?? 'Открыть материал',url}]:[]);
          store.advance(chat,followups[chat.step+1]?.day);
        } catch(error) {
          if (error.code===403) {
            store.optOut(chat.id);
            store.contactBlocked(chat.id,true);
          } else store.defer(chat,error);
        }
      });
    } finally { checking=false; }
  }
  return {process,deliver,miniApp};
}
