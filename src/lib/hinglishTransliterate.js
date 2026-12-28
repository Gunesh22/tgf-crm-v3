import { replaceKnownPhrases, restoreEnglishWord } from './englishWordRestoration';
import { findEnglishBySound } from './cmuPhoneticMatcher';

const HINDI_OVERRIDES = {
  शिविर: 'shivir',
  शाम: 'shaam',
  सुबह: 'subah',
  दोपहर: 'dopahar',
  रात: 'raat',
  कल: 'kal',
  आज: 'aaj',
  परसों: 'parso',
  बात: 'baat',
  करना: 'karna',
  करनी: 'karni',
  करेंगे: 'karenge',
  बोला: 'bola',
  बोली: 'boli',
  बोले: 'bole',
  कहा: 'kaha',
  नहीं: 'nahi',
  नही: 'nahi',
  हाँ: 'haan',
  हां: 'haan',
  हैं: 'hain',
  है: 'hai',
  था: 'tha',
  थी: 'thi',
  थे: 'the',
  में: 'me',
  मैं: 'main',
  को: 'ko',
  से: 'se',
  की: 'ki',
  का: 'ka',
  के: 'ke',
  और: 'aur',
  पर: 'par',
  अभी: 'abhi',
  बाद: 'baad',
  पहले: 'pehle',
  उठाया: 'uthaya',
  नहींउठाया: 'nahi uthaya',
  देना: 'dena',
  देनी: 'deni',
  लेना: 'lena',
  जब: 'jab',
  तब: 'tab',
  वाले: 'wale',
  वाला: 'wala',
  वली: 'wali',
  करवाया: 'karwaya',
  भेजा: 'bheja',
  भेज: 'bhej',
  दिया: 'diya',
  दी: 'di',
  बताया: 'bataya',
  पाए: 'paaye',
  गए: 'gaye',
  वह: 'woh',
  वे: 'wo',
  शादी: 'shaadi',
  घंटा: 'ghanta',
  साल: 'saal',
  सेंटरपर: 'center par',
};

const CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h', ळ: 'l',
  क़: 'q', ख़: 'kh', ग़: 'gh', ज़: 'z', ड़: 'd', ढ़: 'dh', फ़: 'f', य़: 'y',
};

const VOWELS = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo',
  ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
  अं: 'an', अः: 'ah', ऑ: 'o', ऍ: 'e',
};

const MATRAS = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ॉ': 'o', 'ॅ': 'e',
};

const VIRAMA = '्';
const NUKTA = '़';
const ANUSVARA = 'ं';
const CHANDRABINDU = 'ँ';
const VISARGA = 'ः';

function transliterateHindiWord(word) {
  const chars = Array.from(word);
  let out = '';

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (ch === NUKTA || ch === VIRAMA) continue;

    if (ch === ANUSVARA || ch === CHANDRABINDU) {
      const nextCons = next ? CONSONANTS[next] : '';
      out += nextCons && /^[pb]/.test(nextCons) ? 'm' : 'n';
      continue;
    }

    if (ch === VISARGA) {
      out += 'h';
      continue;
    }

    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }

    if (MATRAS[ch]) {
      out += MATRAS[ch];
      continue;
    }

    const combinedNukta = next === NUKTA ? `${ch}${NUKTA}` : ch;
    if (CONSONANTS[combinedNukta]) {
      if (next === NUKTA) i += 1;
      const base = CONSONANTS[combinedNukta];
      const after = chars[i + 1];

      if (after === VIRAMA) {
        out += base;
        i += 1;
        continue;
      }

      if (after && MATRAS[after]) {
        out += base + MATRAS[after];
        i += 1;
        continue;
      }

      const isWordEnd = i === chars.length - 1;
      out += isWordEnd ? base : `${base}a`;
      continue;
    }

    out += ch;
  }

  return out;
}

function transliterateWord(word) {
  if (!word) return '';
  if (!/[\u0900-\u097F]/.test(word)) return word;

  // 1. Exact org/program/alias/curated English dictionary
  const restoredEnglish = restoreEnglishWord(word);
  if (restoredEnglish) return restoredEnglish;

  // 2. Explicit Hindi overrides (never rewritten by phonetic matcher)
  if (HINDI_OVERRIDES[word]) return HINDI_OVERRIDES[word];

  // 3. Fallback transliteration
  const romanApprox = transliterateHindiWord(word);

  // 4. Conservative compressed CMU phonetic match (118,638 words, lazy-loaded)
  const cmuMatch = findEnglishBySound(romanApprox);
  if (cmuMatch) return cmuMatch;

  return romanApprox;
}

export function devanagariToHinglish(text) {
  if (!text) return '';
  const normalized = replaceKnownPhrases(text.replace(/[।॥]+/g, '. '));
  return normalized
    .split(/(\s+)/)
    .map((token) => {
      if (/^\s+$/.test(token)) return token;
      const match = token.match(/^([^\u0900-\u097Fa-zA-Z0-9]*)(.*?)([^\u0900-\u097Fa-zA-Z0-9]*)$/);
      if (!match) return transliterateWord(token);
      const [, lead, core, trail] = match;
      return `${lead}${transliterateWord(core)}${trail}`;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
