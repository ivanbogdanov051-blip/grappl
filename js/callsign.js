// Arena names are put together from these lists, so nobody can type rude words or personal details into one.
const A = ['Swift', 'Sunny', 'Brave', 'Lucky', 'Misty', 'Stormy', 'Silver', 'Golden', 'Cosmic', 'Windy', 'Clever', 'Polar'];
const B = ['Falcon', 'Fox', 'Comet', 'Otter', 'Panda', 'Raven', 'Tiger', 'Cloud', 'Rocket', 'Turtle', 'Lynx', 'Koala'];
const RE = new RegExp(`^(${A.join('|')})(${B.join('|')})[1-9][0-9]$`);
const pick = (l) => l[Math.floor(Math.random() * l.length)];
export const isCallsign = (s) => typeof s === 'string' && s.length <= 16 && RE.test(s);
export const randomName = () => pick(A) + pick(B) + (10 + Math.floor(Math.random() * 90));
