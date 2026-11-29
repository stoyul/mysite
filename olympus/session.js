import { byId } from './report.js';
import { groups, baseCount, baseQuestion, evaluate } from './quiz.js';

const key = 'olympus.session.v1';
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
        s.base.length > baseCount || s.base.some((id,i) => !baseQuestion(s.group,i).options.some(o=>o.id===id))) return null;
    if (s.extras.length && !evaluate(s.group,s.base,s.extras)) return null;
    if (!Number.isInteger(s.cursor) || s.cursor < 0 || s.cursor > 13 ||
        (s.cursor >= 10 && s.base.length !== baseCount) ||
        (s.cursor < 10 && s.base.length < [0,1,2,2,3,4,4,5,6,6][s.cursor])) return null;
    if (s.result && (!Array.isArray(s.result) || !s.result.length ||
        s.result.some(id=>!Object.hasOwn(byId,id) || byId[id].group!==s.group))) return null;
    return s;
  } catch { return null; }
}
export const saveSession = s => writeLocal(key,s ? JSON.stringify(s) : null);
export const hasConsent = () => readLocal(consent) === 'yes';
export const setConsent = yes => writeLocal(consent,yes ? 'yes' : null);

const source = Object.fromEntries(fields.map(key=>[key,new URLSearchParams(location.search).get(key)]).filter(([,value])=>value));
export const attribution = () => hasConsent() ? source : {};
export function track(event, detail = {}) {
  if (!hasConsent() || (document.documentElement.hasAttribute('data-offline') || document.documentElement.hasAttribute('data-hosted-preview')) || location.protocol==='file:') return;
  fetch('/api/events',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
    body:JSON.stringify({event,detail,source,consent:true})}).catch(()=>{});
}
