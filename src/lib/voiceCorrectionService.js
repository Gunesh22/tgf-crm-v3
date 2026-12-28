export const VOICE_CORRECTIONS_VERSION = 1;
export const MAX_VOICE_CORRECTIONS = 500;
const MAX_CORRECTIONS_PER_SAVE = 10;
const MAX_CHANGED_WORDS_RATIO = 0.4;
const MAX_CHANGED_WORDS_COUNT = 5;
const LOCAL_KEY = "tgf_voice_corrections_v1";

function getApiUrl() {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return `${window.location.origin}/api/tejsevak`;
    }
  }
  return "https://tgf-crm-v3.vercel.app/api/tejsevak";
}

const session = {
  voiceWords: [],
  devByLowerOutput: new Map(),
};

function tokenizeWords(text) {
  return String(text || "")
    .split(/\s+/)
    .map((t) =>
      t.replace(
        /^[^a-zA-Z0-9\u0900-\u097F'-]+|[^a-zA-Z0-9\u0900-\u097F'-]+$/g,
        ""
      )
    )
    .filter(Boolean);
}

export function resetVoiceCorrectionSession() {
  session.voiceWords = [];
  session.devByLowerOutput.clear();
}

export function recordVoiceSegment(rawDevanagari, hinglishOutput) {
  const rawTokens = tokenizeWords(rawDevanagari);
  const outTokens = tokenizeWords(hinglishOutput);
  if (outTokens.length === 0) return;

  for (let i = 0; i < outTokens.length; i += 1) {
    const outWord = outTokens[i];
    session.voiceWords.push(outWord);
    const rawWord = rawTokens.length === outTokens.length ? rawTokens[i] : "";
    if (rawWord && /[\u0900-\u097F]/.test(rawWord)) {
      session.devByLowerOutput.set(outWord.toLowerCase(), rawWord);
    }
  }
}

function isValidSwap(fromWord, toWord) {
  if (!fromWord || !toWord) return false;
  if (fromWord.toLowerCase() === toWord.toLowerCase()) return false;
  if (fromWord.length < 3 || toWord.length < 2 || toWord.length > 40) return false;
  if (/^\d+$/.test(fromWord) || /^\d+$/.test(toWord)) return false;
  if (!/[a-zA-Z]/.test(toWord)) return false;
  return true;
}

function findBestAlignedSlice(orig, finalWords) {
  if (finalWords.length <= orig.length) return finalWords;
  let bestOffset = finalWords.length - orig.length;
  let bestMatches = -1;
  for (let offset = 0; offset <= finalWords.length - orig.length; offset += 1) {
    let matches = 0;
    for (let i = 0; i < orig.length; i += 1) {
      if (orig[i].toLowerCase() === finalWords[offset + i].toLowerCase()) matches += 1;
    }
    if (matches >= bestMatches) {
      bestMatches = matches;
      bestOffset = offset;
    }
  }
  return finalWords.slice(bestOffset, bestOffset + orig.length);
}

export function extractVoiceCorrections(finalNotes, attenderName) {
  const orig = session.voiceWords;
  if (orig.length === 0) return [];

  const finalWords = tokenizeWords(finalNotes);
  if (finalWords.length === 0) return [];

  const windowWords = findBestAlignedSlice(orig, finalWords);
  if (
    Math.abs(windowWords.length - orig.length) >
    Math.max(2, Math.floor(orig.length * MAX_CHANGED_WORDS_RATIO))
  ) {
    return [];
  }

  const len = Math.min(orig.length, windowWords.length);
  const diffs = [];
  let totalChanged = 0;

  for (let i = 0; i < len; i += 1) {
    const fromWord = orig[i];
    const toWord = windowWords[i];
    if (fromWord.toLowerCase() === toWord.toLowerCase()) continue;
    totalChanged += 1;

    if (totalChanged > MAX_CHANGED_WORDS_COUNT) return [];

    const devanagari = session.devByLowerOutput.get(fromWord.toLowerCase());
    if (!devanagari || !isValidSwap(fromWord, toWord)) continue;

    diffs.push({
      devanagari,
      voiceOutput: fromWord,
      correctedTo: toWord,
      attenderName: attenderName || "Attender",
      source: "tgf_crm",
    });
  }

  if (len > 0 && totalChanged / len > MAX_CHANGED_WORDS_RATIO) {
    return [];
  }

  return diffs.slice(0, MAX_CORRECTIONS_PER_SAVE);
}

function readLocalItems() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

function writeLocalItems(items) {
  try {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({
        version: VOICE_CORRECTIONS_VERSION,
        items: items.slice(0, MAX_VOICE_CORRECTIONS),
      })
    );
  } catch {}
}

function mergeIntoLocal(candidates) {
  const nowIso = new Date().toISOString();
  const byId = new Map();
  for (const item of readLocalItems()) byId.set(item.id, item);

  for (const c of candidates) {
    const id = `${c.devanagari}__${c.correctedTo.toLowerCase()}`;
    const existing = byId.get(id);
    if (existing) {
      existing.count += 1;
      existing.lastSeenAt = nowIso;
      if (!existing.reporters.includes(c.attenderName)) {
        existing.reporters.push(c.attenderName);
      }
      if (!Array.isArray(existing.sources)) existing.sources = ["tgf_crm"];
      else if (!existing.sources.includes("tgf_crm")) existing.sources.push("tgf_crm");
      continue;
    }

    if (byId.size >= MAX_VOICE_CORRECTIONS) {
      const oldestDismissed = Array.from(byId.values())
        .filter((i) => i.status === "dismissed")
        .sort((a, b) => a.lastSeenAt.localeCompare(b.lastSeenAt))[0];
      if (oldestDismissed) byId.delete(oldestDismissed.id);
      else continue;
    }

    byId.set(id, {
      id,
      devanagari: c.devanagari,
      voiceOutput: c.voiceOutput,
      correctedTo: c.correctedTo,
      status: "pending",
      count: 1,
      reporters: [c.attenderName],
      sources: ["tgf_crm"],
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      version: VOICE_CORRECTIONS_VERSION,
    });
  }

  writeLocalItems(
    Array.from(byId.values()).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
  );
}

export function captureAndLogVoiceCorrections(finalNotes, attenderName) {
  const candidates = extractVoiceCorrections(finalNotes, attenderName);
  resetVoiceCorrectionSession();
  if (candidates.length === 0) return;

  mergeIntoLocal(candidates);

  fetch(getApiUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "logVoiceCorrections",
      source: "tgf_crm",
      attenderName: attenderName || "Attender",
      corrections: candidates,
    }),
  }).catch(() => {});
}

export async function fetchVoiceCorrections() {
  try {
    const res = await fetch(`${getApiUrl()}?action=voiceCorrections`, {
      method: "GET",
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && Array.isArray(data.items)) {
        writeLocalItems(data.items);
        return {
          items: data.items,
          source: "cloud",
          limit: data.limit || MAX_VOICE_CORRECTIONS,
          version: data.version || VOICE_CORRECTIONS_VERSION,
        };
      }
    }
  } catch {}

  return {
    items: readLocalItems(),
    source: "local",
    limit: MAX_VOICE_CORRECTIONS,
    version: VOICE_CORRECTIONS_VERSION,
  };
}

export async function reviewVoiceCorrection(id, status) {
  const nowIso = new Date().toISOString();
  const updated = readLocalItems().map((item) =>
    item.id === id
      ? { ...item, status, reviewedAt: status === "pending" ? "" : nowIso }
      : item
  );
  writeLocalItems(updated);

  try {
    await fetch(getApiUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reviewVoiceCorrection",
        id,
        status,
      }),
    });
  } catch {}

  return updated;
}
