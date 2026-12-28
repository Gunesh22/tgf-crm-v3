// Lazy-loaded phonetic matcher backed by the compact precomputed CMU index
// served from /cmu-sounds.txt (~506 KB Brotli / ~626 KB Gzip, 118,638 words).
// Initial page load pays 0 KB; the index loads once when voice typing starts.

const MIN_SOUND_LENGTH = 7;
const MAX_EDIT_DISTANCE_RATIO = 0.12;
const MIN_AMBIGUITY_MARGIN = 0.04;

let soundIndex = null;
let loadPromise = null;

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

function normalizeSound(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/oo/g, 'u')
    .replace(/ee/g, 'i')
    .replace(/kv/g, 'kw')
    .replace(/(.)\1+/g, '$1');
}

function buildIndex(raw) {
  const index = new Map();
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const sep = line.indexOf(':');
    if (sep <= 0) continue;
    const word = line.slice(0, sep);
    const sound = line.slice(sep + 1);
    if (!word || sound.length < 4) continue;
    const first = sound[0];
    let bucket = index.get(first);
    if (!bucket) {
      bucket = [];
      index.set(first, bucket);
    }
    bucket.push({ word, sound });
  }
  return index;
}

export function loadCmuPhoneticIndex() {
  if (soundIndex) return Promise.resolve();
  if (loadPromise) return loadPromise;
  if (typeof fetch !== 'function') return Promise.resolve();

  loadPromise = fetch('/cmu-sounds.txt')
    .then((res) => (res.ok ? res.text() : ''))
    .then((text) => {
      if (text) {
        soundIndex = buildIndex(text);
      }
    })
    .catch(() => {
      loadPromise = null;
    });

  return loadPromise;
}

function editDistance(a, b) {
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= b.length; j += 1) {
      const old = prev[j];
      const bj = b[j - 1];
      const cost = ai === bj ? 0 : VOWELS.has(ai) && VOWELS.has(bj) ? 0.25 : 1;
      const ins = prev[j] + 1;
      const del = prev[j - 1] + 1;
      const sub = diag + cost;
      prev[j] = ins < del ? (ins < sub ? ins : sub) : del < sub ? del : sub;
      diag = old;
    }
  }

  return prev[b.length];
}

function matchSingleSound(inputSound) {
  if (!soundIndex || inputSound.length < MIN_SOUND_LENGTH) return null;

  const candidates = soundIndex.get(inputSound[0]);
  if (!candidates) return null;

  let bestWord = '';
  let bestScore = Infinity;
  let secondBestScore = Infinity;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (Math.abs(candidate.sound.length - inputSound.length) > 2) continue;

    const maxLen = Math.max(inputSound.length, candidate.sound.length);
    const dist = editDistance(inputSound, candidate.sound);
    const score = dist / maxLen;

    if (score < bestScore) {
      if (bestWord && candidate.word !== bestWord) {
        secondBestScore = bestScore;
      }
      bestScore = score;
      bestWord = candidate.word;
    } else if (candidate.word !== bestWord && score < secondBestScore) {
      secondBestScore = score;
    }
  }

  if (bestScore > MAX_EDIT_DISTANCE_RATIO) return null;
  if (secondBestScore !== Infinity && secondBestScore - bestScore < MIN_AMBIGUITY_MARGIN) {
    return null;
  }

  return bestWord || null;
}

export function findEnglishBySound(romanApprox) {
  if (!soundIndex || !romanApprox) return null;

  const inputSound = normalizeSound(romanApprox);
  if (inputSound.length < MIN_SOUND_LENGTH) return null;

  const direct = matchSingleSound(inputSound);
  if (direct) return direct;

  // Handle regular English plurals (e.g. "instrakshans" -> "instructions")
  if (inputSound.endsWith('s') && inputSound.length - 1 >= MIN_SOUND_LENGTH) {
    const singular = matchSingleSound(inputSound.slice(0, -1));
    if (singular && !singular.endsWith('s')) {
      return `${singular}s`;
    }
  }

  return null;
}

// Exported for offline Node verification tests only.
export function __initCmuIndexFromText(raw) {
  soundIndex = buildIndex(raw);
}
