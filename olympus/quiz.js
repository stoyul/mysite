import { byId } from './archetypes.js?v=20261210-7';
import { answerBank, questionBank } from './answers.js?v=20261210-7';

export const groups = {
  f: { name: 'Женские образы', image: './art/urania.webp' },
  m: { name: 'Мужские образы', image: './art/zeus.webp' },
};

export const baseCount = questionBank.length;
export const unsure = 'unsure';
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
  return Number.isInteger(index) && index >= 0 && index < baseCount && Object.hasOwn(groups, group) &&
    (answer === unsure || (typeof answer === 'string' && Object.hasOwn(answerBank[group], answer)));
}

export function evaluate(group, base) {
  if (!Array.isArray(base) || base.length !== baseCount ||
      !Array.from(base).every((answer, index) => validBaseAnswer(group, index, answer))) return null;

  const rank = pool(group).map(({ id }) => {
    const areas = base.flatMap((answer, index) => answer === id ? [questionBank[index].area] : []);
    return { id, points: areas.length, areas: [...new Set(areas)] };
  }).filter(item => item.points > 0)
    .sort((a, b) => b.points - a.points || b.areas.length - a.areas.length);

  const [first, second] = rank;
  const clear = Boolean(first?.areas.length >= 2 && first.points >= 3 && first.points - (second?.points ?? 0) >= 2);
  const repeated = rank.filter(item => item.points >= 2);
  const candidates = repeated.length ? repeated : rank;
  // Only show a shortlist when the answers give room to favor some images over the rest.
  const leaders = !repeated.length && candidates.length > 3 ? [] : candidates.slice(0, 3).map(item => item.id);
  return { rank, clear, leaders };
}
