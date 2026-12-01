import { archetypes } from './archetypes.js';
import { answerBank } from './answers.js';

export const groups = {
  f: { name: 'Женские образы', image: './art/urania.webp' },
  m: { name: 'Мужские образы', image: './art/zeus.webp' },
};

const prompts = [
  'Как ты понимаешь, что тебе хорошо в отношениях с партнером?',
  'В какой задаче тебе хочется проявить себя?',
  'На что тебе хочется потратить свободное время?',
  'Что тебя особенно расстроило бы в близких отношениях?',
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

export const maxChoices = 3;
export const answerOrder = answer => Array.isArray(answer) ? answer : typeof answer==='string' ? [answer] : [];

export function validBaseAnswer(group,index,answer) {
  const choices = answerOrder(answer);
  return choices.length>0 && choices.length<=maxChoices && new Set(choices).size===choices.length &&
    (!choices.includes(unsure) || choices.length===1) &&
    choices.every(id=>baseQuestion(group,index).options.some(option=>option.id===id));
}

function ranking(group, base, extra) {
  return pool(group).map(({id})=>{
    const matched = contexts.flatMap((area,index)=>{
      const priority=answerOrder(base[index]).indexOf(id);
      return priority<0 ? [] : [{area,points:maxChoices-priority}];
    });
    const areas = [...new Set(matched.map(item=>item.area))];
    const points = matched.reduce((sum,item)=>sum+item.points,0) +
      extra.filter(answer=>answer===id).length*2;
    return {id,areas,mentions:matched.length,points,score:points/24};
  }).filter(item=>item.areas.length>0)
    .sort((a,b)=>b.points-a.points || b.areas.length-a.areas.length);
}

export function evaluate(group,base,extras=[]) {
  if (!Object.hasOwn(groups,group) || !Array.isArray(base) || !Array.isArray(extras) ||
      base.length!==baseCount || extras.length>maxExtra ||
      base.some((answer,i)=>!validBaseAnswer(group,i,answer))) return null;

  const validated=[];
  for (let index=0; index<=extras.length; index++) {
    const rank = ranking(group,base,validated);
    const [top,runnerUp] = rank;
    const recurring = rank.filter(item=>item.mentions>=2);
    const near = rank.filter(item=>top.points-item.points<3).slice(0,3);
    const clear = Boolean(top?.areas.length>=2 && (!runnerUp || top.points-runnerUp.points>=3));
    const questionIndex = extraContexts[index];
    const question = !clear && near.length>=2 && questionIndex!==undefined
      ? {title:[
          'Если у тебя есть время только на одно из этого, что выберешь?',
          'Вспомни конкретный момент с близким человеком. Что в нем важнее для тебя?',
          'Вспомни последнее дело, которое тебя увлекло. Что в нем ближе всего?',
        ][index],options:[...near.map(({id})=>({id,text:answerBank[group][id][questionIndex]})),unsureOption]}
      : null;
    if (index===extras.length) {
      const currentNeeds=answerOrder(base[baseCount-1]).filter(id=>id!==unsure);
      return {
        question,leaders:recurring.slice(0,clear?4:3).map(item=>item.id),rank,clear,
        currentNeed:currentNeeds[0] ?? null,currentNeeds,
      };
    }
    if (!question?.options.some(option=>option.id===extras[index])) return null;
    validated.push(extras[index]);
  }
}
