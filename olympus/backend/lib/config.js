import { channelUrl, telegramPostUrl } from '../../content.js';
function httpsUrl(value) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Expected an HTTPS URL');
  return url.href;
}
export function readSettings(env) {
  const website = httpsUrl(env.SITE_URL);
  const bot = {
    token:env.TELEGRAM_TOKEN, username:env.TELEGRAM_BOT,
    chat:env.TELEGRAM_CHANNEL_ID || '@goddesslinea', channel:env.TELEGRAM_CHANNEL_URL || channelUrl,
    secret:env.TELEGRAM_WEBHOOK_SECRET,
    ownerId:env.TELEGRAM_OWNER_ID || '',
    post:httpsUrl(env.TELEGRAM_ARCHETYPES_POST_URL || telegramPostUrl),
  };
  if (bot.ownerId && !/^[1-9]\d{0,15}$/.test(bot.ownerId)) throw Error('TELEGRAM_OWNER_ID must be a numeric Telegram user ID.');
  if (bot.post && !/^https:\/\/t\.me\/(?:c\/\d+|[A-Za-z0-9_]{5,32})\/[1-9]\d*$/.test(bot.post)) {
    throw Error('TELEGRAM_ARCHETYPES_POST_URL must be a link to a Telegram post.');
  }
  const enabled = Boolean(bot.token || bot.username || bot.secret);
  if (enabled && (!website || !bot.token || !/^[A-Za-z0-9_]{5,32}$/.test(bot.username ?? '') ||
      !/^(@[A-Za-z0-9_]{5,32}|-?\d+)$/.test(bot.chat ?? '') ||
      !/^https:\/\/t\.me\//.test(bot.channel ?? '') || !/^[A-Za-z0-9_-]{32,256}$/.test(bot.secret ?? ''))) {
    throw Error('Fill in all TELEGRAM_* settings. See README.md.');
  }
  return {
    bot: enabled ? bot : null, host:env.HOST ?? '127.0.0.1', port:Number(env.PORT ?? 3030),
    database:env.DATABASE_PATH ?? 'data/olympus.sqlite',
    website,
    productLinks:Object.fromEntries(Object.entries(JSON.parse(env.PRODUCT_LINKS_JSON || '{}')).map(([id,url])=>[id,httpsUrl(url)])),
    legal:{privacyUrl:httpsUrl(env.PRIVACY_URL),impressumUrl:httpsUrl(env.IMPRESSUM_URL)},
  };
}
