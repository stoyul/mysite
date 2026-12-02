export const channelUrl = 'https://t.me/goddesslinea';
export const telegramPostUrl = 'https://t.me/goddesslinea/181';

export const products = [
  {id:'gifts',name:'Искусство дарить',description:'Найди подарок, в котором человек узнает, что ты заметила важное для него.',image:'./art/pandemos.webp'},
  {id:'love',name:'Искусство любить',description:'Разберись, через какие поступки вы с близким чувствуете любовь.',image:'./art/urania.webp'},
  {id:'talk',name:'Искусство говорить',description:'Подбери слова для благодарности, поддержки и важных разговоров.',image:'./art/hera.webp'},
  {id:'conflict',name:'Искусство решать конфликты',description:'Пойми, чего вам обоим не хватает в споре, и найди слова, чтобы об этом сказать.',image:'./art/queen.webp'},
  {id:'realization',name:'Искусство реализовываться',description:'Исследуй, какие задачи дают тебе силы и как опереться на свои способности в работе.',image:'./art/athena.webp'},
  {id:'agreement',name:'Искусство договариваться',description:'Разбери знакомые ситуации и посмотри, как две потребности могут встретиться в одной договоренности.',image:'./art/artemis.webp'},
  {id:'pairs',name:'Все со всеми',description:'Посмотри, что сближает разные архетипы и где им сложнее услышать друг друга.',image:'./art/hero.webp'},
  {id:'planner',name:'Планировщик реализации на 90 дней',description:'Выбери одно направление и разложи его на небольшие действия.'},
].map(product=>({...product,category:'guides'}));

products.push(
  {id:'book',name:'Союзы Олимпа',description:'Книга Юлии Стояновой о потребностях и отношениях через образы греческих богов и богинь.',category:'main',image:'./art/cover.webp'},
  {id:'cards',name:'Карты «Тень и сила»',description:'Колода для работы с архетипами и наблюдения за собой.',category:'main',image:'./art/demeter.webp'},
  {id:'course',name:'Курс «Союзы Олимпа»',description:'Практика понимания себя и близких через потребности.',category:'main',image:'./art/athena.webp'},
);
