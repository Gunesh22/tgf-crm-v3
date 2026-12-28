const WORD_OVERRIDES = {
  कॉल: 'call',
  कोल: 'call',
  फोन: 'phone',
  नंबर: 'number',
  इंटरेस्टेड: 'interested',
  रजिस्ट्रेशन: 'registration',
  व्हाट्सएप: 'WhatsApp',
  मैसेज: 'message',
  शिविर: 'shivir',
  प्रोग्राम: 'program',
  मीटिंग: 'meeting',
  ऑनलाइन: 'online',
  ऑफलाइन: 'offline',
  डेट: 'date',
  टाइम: 'time',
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
  बिजी: 'busy',
  उठाया: 'uthaya',
  नहींउठाया: 'nahi uthaya',
  डिटेल्स: 'details',
  डिटेल: 'detail',
  इंफो: 'info',
  इन्फो: 'info',
  सेंड: 'send',
  रजिस्टर्ड: 'registered',
  रजिस्टर: 'register',
  ऑलरेडी: 'already',
  एडवांस: 'advanced',
  रिमाइंडर: 'reminder',
  फॉलो: 'follow',
  अप: 'up',
  फॉलोअप: 'follow up',
  अटेंड: 'attend',
  अटेंडेड: 'attended',
  रिसीव: 'receive',
  रिसीव्ड: 'received',
  रेडी: 'ready',
  नेक्स्ट: 'next',
  टुमॉरो: 'tomorrow',
  मॉर्निंग: 'morning',
  इवनिंग: 'evening',
  आफ्टरनून: 'afternoon',
  कन्फर्म: 'confirm',
  कैंसिल: 'cancel',
  पेमेंट: 'payment',
  लिंक: 'link',
  चेक: 'check',
  डन: 'done',
  डेज: 'days',
  मंथ: 'month',
  लास्ट: 'last',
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
  सर: 'sir',
  मैम: "ma'am",
  मैडम: 'madam',
  बट: 'but',
  बिकॉज़: 'because',
  बिकॉज: 'because',
  सुपर: 'super',
  ह्यूमन: 'human',
  स्पिरिचुअल: 'spiritual',
  स्पिरिच्युअल: 'spiritual',
  हैबिट: 'habit',
  हैबिट्स: 'habits',
  वर्कशॉप: 'workshop',
  सेशन: 'session',
  बैच: 'batch',
  बेसिक: 'basic',
  एडवांस्ड: 'advanced',
  मेडिटेशन: 'meditation',
  चैलेंज: 'challenge',
  स्ट्रेस: 'stress',
  फ्री: 'free',
  जनवरी: 'January',
  फरवरी: 'February',
  फ़रवरी: 'February',
  मार्च: 'March',
  अप्रैल: 'April',
  मई: 'May',
  जून: 'June',
  जुलाई: 'July',
  अगस्त: 'August',
  सितंबर: 'September',
  अक्टूबर: 'October',
  नवंबर: 'November',
  दिसंबर: 'December',
  संडे: 'Sunday',
  मंडे: 'Monday',
  ट्यूसडे: 'Tuesday',
  वेडनेसडे: 'Wednesday',
  थर्सडे: 'Thursday',
  फ्राइडे: 'Friday',
  सैटरडे: 'Saturday',
  वीक: 'week',
  वीकेंड: 'weekend',
  ईयर: 'year',
  मिनट: 'minute',
  मिनट्स: 'minutes',
  घंटा: 'ghanta',
  आवर: 'hour',
  आवर्स: 'hours',
  फैमिली: 'family',
  ऑफिस: 'office',
  बिजनेस: 'business',
  जॉब: 'job',
  प्रॉब्लम: 'problem',
  इश्यू: 'issue',
  हेल्थ: 'health',
  हॉस्पिटल: 'hospital',
  डॉक्टर: 'doctor',
  ट्रैवल: 'travel',
  ट्रेन: 'train',
  फ्लाइट: 'flight',
  शादी: 'shaadi',
  फंक्शन: 'function',
  इवेंट: 'event',
  कोर्स: 'course',
  क्लास: 'class',
  फीस: 'fees',
  चार्ज: 'charge',
  अमाउंट: 'amount',
  पे: 'pay',
  यूपीआई: 'UPI',
  जीपे: 'GPay',
  फोनपे: 'PhonePe',
  पेटीएम: 'Paytm',
  स्क्रीनशॉट: 'screenshot',
  फॉर्म: 'form',
  फिल: 'fill',
  सबमिट: 'submit',
  जॉइन: 'join',
  जॉइनिंग: 'joining',
  स्टार्ट: 'start',
  कंटिन्यू: 'continue',
  कंप्लीट: 'complete',
  पेंडिंग: 'pending',
  कॉलिंग: 'calling',
  रिंगिंग: 'ringing',
  स्विच: 'switch',
  ऑफ: 'off',
  अवेलेबल: 'available',
  पॉसिबल: 'possible',
  इंपॉर्टेंट: 'important',
  अर्जेंट: 'urgent',
  पर्सनल: 'personal',
  नॉर्मल: 'normal',
  स्पेशल: 'special',
  रीशेड्यूल: 'reschedule',
  पोस्टपोन: 'postpone',
  चेंज: 'change',
  अपडेट: 'update',
  रिक्वेस्ट: 'request',
  रिप्लाई: 'reply',
  फीडबैक: 'feedback',
  सपोर्ट: 'support',
  हेल्प: 'help',
  गाइड: 'guide',
  प्रैक्टिस: 'practice',
  ग्रुप: 'group',
  मेंबर: 'member',
  टीम: 'team',
  बुक: 'book',
  बुकिंग: 'booking',
  सीट: 'seat',
  सीट्स: 'seats',
  स्लॉट: 'slot',
  लिस्ट: 'list',
  डेटा: 'data',
  ईमेल: 'email',
  मेल: 'mail',
  एड्रेस: 'address',
  लोकेशन: 'location',
  सिटी: 'city',
  स्टेट: 'state',
  कंट्री: 'country',
  सेंटर: 'center',
  सेंटरपर: 'center par',
  यूट्यूब: 'YouTube',
  इंस्टाग्राम: 'Instagram',
  फेसबुक: 'Facebook',
  गूगल: 'Google',
  ज़ूम: 'Zoom',
  जूम: 'Zoom',
  वीडियो: 'video',
  ऑडियो: 'audio',
  ओके: 'ok',
  थैंक्यू: 'thank you',
  थैंक: 'thank',
  यू: 'you',
  प्लीज: 'please',
  सॉरी: 'sorry',
  एक्चुअली: 'actually',
  ऑलमोस्ट: 'almost',
  प्रोबेबली: 'probably',
  मेबी: 'maybe',
  डेफिनेटली: 'definitely',
  शोर: 'sure',
  श्योर: 'sure',
  कन्फर्मेशन: 'confirmation',
  इन्फॉर्मेशन: 'information',
  इंफॉर्मेशन: 'information',
  अपॉइंटमेंट: 'appointment',
  कमेंट: 'comment',
  ऑप्शन: 'option',
  टेंशन: 'tension',
  कंडीशन: 'condition',
  सिचुएशन: 'situation',
  पॉजिटिव: 'positive',
  नेगेटिव: 'negative',
  डायरेक्ट: 'direct',
  ऑफर: 'offer',
  डिस्काउंट: 'discount',
  कूपन: 'coupon',
  रिफंड: 'refund',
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

function transliterateWord(word) {
  if (!word) return '';
  if (WORD_OVERRIDES[word]) return WORD_OVERRIDES[word];
  if (!/[\u0900-\u097F]/.test(word)) return word;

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

export function devanagariToHinglish(text) {
  if (!text) return '';
  return text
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
