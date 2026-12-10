import { groups, baseCount, validBaseAnswer } from './quiz.js?v=20261210-7x3';

const key = 'olympus.session.v3';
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
    if (!s || !Object.hasOwn(groups,s.group) || !Array.isArray(s.base) ||
        s.base.length > baseCount || !s.base.every((answer,i) => validBaseAnswer(s.group,i,answer)) ||
        !Number.isInteger(s.cursor) || s.cursor < 0 || s.cursor > s.base.length ||
        (s.cursor===baseCount ? s.result!==true : Boolean(s.result))) return null;
    return s;
  } catch { return null; }
}
export function saveSession(s) {
  writeLocal(key,s ? JSON.stringify(s) : null);
  if (!s) {
    writeLocal('olympus.session.v1',null);
    writeLocal('olympus.session.v2',null);
  }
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
