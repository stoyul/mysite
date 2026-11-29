import { archetypes } from './archetypes.js';
import { answerBank } from './answers.js';

export const groups = {
  f: { name: 'Женские архетипы', image: './art/urania.webp' },
  m: { name: 'Мужские архетипы', image: './art/zeus.webp' },
};

const prompts = [
  'Что для тебя особенно важно в жизни?',
  'Что задевает тебя сильнее всего?',
  'Какой комплимент тебе хотелось бы услышать?',
  'По чему ты понимаешь, что тебя любят?',
  'В какой момент ты чувствуешь, что у тебя получилось?',
  'Как ты обычно реагируешь, когда разговор перерастает в спор?',
  'Какой момент принес бы тебе настоящую радость?',
];

const rules = { primary: 4, related: 1, clarification: 2, similar: 0.12, maxExtra: 3 };
const siblings = {
  pandemos:'urania', urania:'pandemos', hera:'demeter', demeter:'hera', athena:'artemis',
  artemis:'athena', kore:'queen', queen:'hestia', hestia:'queen',
  zeus:'apollo', poseidon:'dionysus', hades:'hephaestus', apollo:'zeus',
  hermes:'ares', ares:'hermes', hephaestus:'hades', dionysus:'poseidon',
};
const extra = [
  ['Какого изменения тебе сейчас особенно хочется?', a => a.need],
  ['Какая фраза больше похожа на твою?', a => a.phrase],
  ['Какой небольшой шаг хочется сделать первым?', a => a.practice],
];

export function pool(group) {
  return archetypes.filter(a => a.group === group);
}
export const baseCount = prompts.length;
export function baseQuestion(group, index) {
  const roster = pool(group);
  const options = roster.map((a,i) => ({
    id:a.id, text:answerBank[group][index][i], weights:{[a.id]:rules.primary, [siblings[a.id]]:rules.related},
  }));
  const shift = (index * 5 + 2) % options.length;
  return { title:prompts[index], options:options.slice(shift).concat(options.slice(0,shift)) };
}
function ranked(group, base, extras) {
  const roster = pool(group);
  const totals = new Map(roster.map(a => [a.id, 0]));
  const maximum = new Map(roster.map(a => [a.id, 0]));
  base.forEach((id, i) => {
    const question = baseQuestion(group, i);
    const weights = question.options.find(o => o.id === id)?.weights ?? {};
    for (const a of roster) {
      totals.set(a.id, totals.get(a.id) + (weights[a.id] ?? 0));
      maximum.set(a.id, maximum.get(a.id) + Math.max(...question.options.map(o => o.weights[a.id] ?? 0)));
    }
  });
  extras.forEach(id => totals.set(id, totals.get(id) + rules.clarification));
  const denominatorExtra = extras.length * rules.clarification;
  return roster.map(a => ({id:a.id, score:totals.get(a.id) / (maximum.get(a.id) + denominatorExtra)}))
    .sort((a,b) => b.score - a.score);
}
export function evaluate(group, base, extras = []) {
  if (!Object.hasOwn(groups,group) || !Array.isArray(base) || !Array.isArray(extras) ||
      base.length !== baseCount || extras.length > rules.maxExtra ||
      base.some((id,i) => !baseQuestion(group,i).options.some(o => o.id === id))) return null;
  const validated = [];
  for (let index = 0; index <= extras.length; index++) {
    const rank = ranked(group, base, validated);
    const near = rank.filter(a => rank[0].score - a.score <= rules.similar && a.score > 0);
    const question = near.length > 1 && index < rules.maxExtra
      ? {title:extra[index][0], options:near.map(({id}) => ({id,text:extra[index][1](archetypes.find(a => a.id === id))}))}
      : null;
    if (index === extras.length) return { question, leaders:near.slice(0,3).map(a=>a.id), rank };
    if (!question?.options.some(a=>a.id===extras[index])) return null;
    validated.push(extras[index]);
  }
}
