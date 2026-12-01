import { archetypes } from './archetypes.js';
import { answerBank } from './answers.js';

export const groups = {
  f: { name: 'Женские образы', image: './art/urania.webp' },
  m: { name: 'Мужские образы', image: './art/zeus.webp' },
};

const prompts = [
  'По чему ты замечаешь, что тебе хорошо в близких отношениях?',
  'В какой задаче тебе хочется проявить себя?',
  'На что тебе хочется потратить свободное время?',
  'Что тебя особенно задело бы в близком общении?',
  'Вспомни недавний момент, когда у тебя появилось время для себя. Чего захотелось?',
  'Вспомни удачное дело. Что в результате особенно ценно?',
  'А чего тебе больше всего не хватает именно сейчас?',
];
const contexts = ['close','work','personal','close','personal','work'];
const extraContexts = [2,0,1];
export const contextLabels = {close:'в отношениях',work:'в делах',personal:'в личном времени'};
export const baseCount = prompts.length;
export const maxExtra = extraContexts.length;
export const unsure = 'unsure';
const unsureOption = { id:unsure, text:'Пока ни один ответ не подходит' };

export function pool(group) {
  return archetypes.filter(a => a.group === group);
}

export function baseQuestion(group,index) {
  const options = pool(group).map(a=>({id:a.id,text:answerBank[group][a.id][index]}));
  const shift = (index * 5 + 2) % options.length;
  return {title:prompts[index],options:[...options.slice(shift),...options.slice(0,shift),unsureOption]};
}

function ranking(group, base, extra) {
  return pool(group).map(({id})=>{
    const matched = contexts.filter((_,index)=>base[index]===id);
    const areas = [...new Set(matched)];
    const support = extra.filter(answer=>answer===id).length;
    return {id,areas,mentions:matched.length+support,score:(matched.length+support)/9};
  }).filter(item=>item.areas.length>0)
    .sort((a,b)=>b.mentions-a.mentions || b.areas.length-a.areas.length);
}

export function evaluate(group,base,extras=[]) {
  if (!Object.hasOwn(groups,group) || !Array.isArray(base) || !Array.isArray(extras) ||
      base.length!==baseCount || extras.length>maxExtra ||
      base.some((id,i)=>!baseQuestion(group,i).options.some(option=>option.id===id))) return null;

  const validated=[];
  for (let index=0; index<=extras.length; index++) {
    const rank = ranking(group,base,validated);
    const near = rank.filter(item=>rank[0].mentions-item.mentions<=1);
    const stable = rank.filter(item=>item.areas.length>=2);
    const clear = stable[0] && (rank.length===1 || stable[0].mentions>=rank.find(item=>item.id!==stable[0].id).mentions+2);
    const questionIndex = extraContexts[index];
    const question = !clear && near.length>=2 && near.length<=3 && questionIndex!==undefined
      ? {title:[
          'Если у тебя есть время только на одно из этого, что выберешь?',
          'Вспомни конкретный момент с близким человеком. Что в нем важнее для тебя?',
          'Вспомни последнее дело, которое тебя увлекло. Что в нем ближе всего?',
        ][index],options:[...near.map(({id})=>({id,text:answerBank[group][id][questionIndex]})),unsureOption]}
      : null;
    if (index===extras.length) {
      const leaders = clear ? [stable[0].id] : near.length<=3 && near.some(item=>item.mentions>=2)
        ? near.filter(item=>item.mentions>=2).map(item=>item.id) : [];
      return {
        question,leaders,rank,clear:Boolean(clear),
        currentNeed:base[baseCount-1]===unsure ? null : base[baseCount-1],
      };
    }
    if (!question?.options.some(option=>option.id===extras[index])) return null;
    validated.push(extras[index]);
  }
}
