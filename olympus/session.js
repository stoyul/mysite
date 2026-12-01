import { groups, baseCount, maxExtra, validBaseAnswer, evaluate } from './quiz.js';

const key = 'olympus.session.v2';
const consent = 'olympus.analytics.v1';
const fields = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'];

export function readLocal(name) {
  try { return localStorage.getItem(name); } catch { return null; }
}
export function writeLocal(name, value) {
  try { value === null ? localStorage.removeItem(name) : localStorage.setItem(name,value); } catch {}
}
export function loadSession() {
  try {
    const s = JSON.parse(readLocal(key));
    if (!Object.hasOwn(groups,s.group) || !Array.isArray(s.base) || !Array.isArray(s.extras) ||
        s.base.length > baseCount || s.base.some((answer,i) => !validBaseAnswer(s.group,i,answer))) return null;
    if (s.extras.length && !evaluate(s.group,s.base,s.extras)) {
      if (!evaluate(s.group,s.base)) return null;
      s.extras=[];
      s.cursor=baseCount;
    }
    if (!Number.isInteger(s.cursor) || s.cursor<0 || s.cursor>baseCount+maxExtra ||
        s.base.length<Math.min(s.cursor,baseCount) || s.extras.length<Math.max(0,s.cursor-baseCount) ||
        (s.result && (s.result!==true || !evaluate(s.group,s.base,s.extras)))) return null;
    return s;
  } catch { return null; }
}
export function saveSession(s) {
  writeLocal(key,s ? JSON.stringify(s) : null);
  if (!s) writeLocal('olympus.session.v1',null);
}
export const hasConsent = () => readLocal(consent) === 'yes';
export const setConsent = yes => writeLocal(consent,yes ? 'yes' : null);

const source = Object.fromEntries(fields.map(key=>[key,new URLSearchParams(location.search).get(key)]).filter(([,value])=>value));
export const attribution = () => hasConsent() ? source : {};
export function track(event, detail = {}) {
  if (!hasConsent() || (document.documentElement.hasAttribute('data-offline') || document.documentElement.hasAttribute('data-hosted-preview')) || location.protocol==='file:') return;
  fetch('./api/events',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
    body:JSON.stringify({event,detail,source,consent:true})}).catch(()=>{});
}
