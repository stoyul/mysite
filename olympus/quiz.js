import { byId } from './archetypes.js?v=20261210-7';
import { answerBank, questionBank } from './answers.js?v=20261210-7';

export const groups = {
  f: { name: 'Женские образы', image: './art/urania.webp' },
  m: { name: 'Мужские образы', image: './art/zeus.webp' },
};

export const baseCount = questionBank.length;
export const unsure = 'unsure';
export const maxChoices = 3;
export const answerOrder = answer => Array.isArray(answer) ? answer :
  typeof answer === 'string' && answer !== unsure ? [answer] : [];
export const contextLabels = { personal: 'в личном времени', work: 'в делах', close: 'в общении с близкими' };

export function pool(group) {
  return Object.keys(answerBank[group] ?? {}).map(id => byId[id]);
}

export function baseQuestion(group, index) {
  const { title } = questionBank[index];
  const options = pool(group).map(({ id }) => ({ id, text: answerBank[group][id][index] }));
  const shift = (index * 3 + 2) % options.length;
  return { title, options: [...options.slice(shift), ...options.slice(0, shift)] };
}

export function validBaseAnswer(group, index, answer) {
  if (!Number.isInteger(index) || index < 0 || index >= baseCount || !Object.hasOwn(groups, group)) return false;
  if (answer === unsure) return true;
  const choices = answerOrder(answer);
  return choices.length > 0 && choices.length <= maxChoices && new Set(choices).size === choices.length &&
    Array.from(choices).every(id => typeof id === 'string' && Object.hasOwn(answerBank[group], id));
}

export function evaluate(group, base) {
  if (!Array.isArray(base) || base.length !== baseCount ||
      !Array.from(base).every((answer, index) => validBaseAnswer(group, index, answer))) return null;

  const answers = base.map(answerOrder);
  const rank = pool(group).map(({ id }) => {
    const matches = answers.flatMap((ordered, index) => {
      const priority = ordered.indexOf(id);
      return priority < 0 ? [] : [{ area: questionBank[index].area, points: maxChoices - priority }];
    });
    const points = matches.reduce((sum, match) => sum + match.points, 0);
    return { id, points, mentions: matches.length, areas: [...new Set(matches.map(match => match.area))] };
  }).filter(item => item.points > 0)
    .sort((a, b) => b.points - a.points || b.areas.length - a.areas.length || b.mentions - a.mentions);

  const [first, second] = rank;
  const clear = Boolean(first?.areas.length >= 2 && first.mentions >= 3 &&
    first.points - (second?.points ?? 0) >= maxChoices * 2);
  const repeated = rank.filter(item => item.mentions >= 2);
  const candidates = repeated.length ? repeated : rank;
  // Only show a shortlist when the answers give room to favor some images over the rest.
  const leaders = !repeated.length && candidates.length > 3 ? [] : candidates.slice(0, 3).map(item => item.id);
  return { rank, clear, leaders };
}
