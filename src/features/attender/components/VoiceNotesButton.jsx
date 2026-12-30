import React, { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { devanagariToHinglish } from "../../../lib/hinglishTransliterate";
import { loadCmuPhoneticIndex } from "../../../lib/cmuPhoneticMatcher";
import { recordVoiceSegment } from "../../../lib/voiceCorrectionService";
import { trackVoiceUsage } from "../../../lib/voiceUsageService";

function extractFinalDelta(rawFinal, lastFinalRaw) {
  if (!lastFinalRaw) return { delta: rawFinal, stale: false };
  if (rawFinal === lastFinalRaw || lastFinalRaw.startsWith(`${rawFinal} `)) {
    return { delta: "", stale: true };
  }
  if (rawFinal.startsWith(`${lastFinalRaw} `)) {
    return { delta: rawFinal.slice(lastFinalRaw.length).trim(), stale: false };
  }
  const prevWords = lastFinalRaw.split(/\s+/);
  const nextWords = rawFinal.split(/\s+/);
  if (nextWords.length >= prevWords.length) {
    let matchCount = 0;
    while (matchCount < prevWords.length && prevWords[matchCount] === nextWords[matchCount]) {
      matchCount += 1;
    }
    if (matchCount >= Math.max(1, prevWords.length - 1) && matchCount < nextWords.length) {
      return { delta: nextWords.slice(matchCount).join(" "), stale: false };
    }
  }
  return { delta: rawFinal, stale: false };
}

function getSpeechRecognitionCtor() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function VoiceNotesButton({ onTranscript, hidden = false }) {
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const recognitionRef = useRef(null);
  const interimRef = useRef("");
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const supported = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {}
    };
  }, []);

  const toggleListening = () => {
    setErrorMsg("");
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg("Voice typing works in Chrome on Android/Desktop.");
      return;
    }

    loadCmuPhoneticIndex();

    try {
      const rec = new Ctor();
      rec.lang = "hi-IN";
      rec.interimResults = true;
      rec.continuous = true;

      const processedFinals = new Set();
      let lastFinalRaw = "";
      let lastFinalDeltaHinglish = "";
      let lastFinalAt = 0;

      rec.onresult = (event) => {
        const finalParts = [];
        const interimParts = [];
        const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;
        for (let i = startIdx; i < event.results.length; i += 1) {
          const resItem = event.results[i];
          const item = resItem?.[0]?.transcript;
          if (!item) continue;
          if (resItem.isFinal) {
            if (processedFinals.has(i)) continue;
            processedFinals.add(i);
            finalParts.push(item);
          } else {
            interimParts.push(item);
          }
        }

        const rawInterim = interimParts.join(" ").trim();
        const nextInterim = rawInterim ? devanagariToHinglish(rawInterim) : "";
        interimRef.current = nextInterim;
        setInterimText(nextInterim);

        const rawFinal = finalParts.join(" ").trim();
        if (rawFinal) {
          interimRef.current = "";
          setInterimText("");
          const now = Date.now();
          if (rawFinal === lastFinalRaw && now - lastFinalAt < 4000) return;

          const { delta, stale } = extractFinalDelta(rawFinal, lastFinalRaw);
          if (stale) return;

          lastFinalRaw = rawFinal;
          lastFinalAt = now;
          if (!delta) return;

          const hinglish = devanagariToHinglish(delta);
          if (hinglish) {
            lastFinalDeltaHinglish = hinglish;
            recordVoiceSegment(delta, hinglish);
            trackVoiceUsage("voice_use");
            onTranscriptRef.current(hinglish);
          }
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed") {
          setErrorMsg("Allow microphone permission in browser.");
        } else if (ev.error === "network") {
          setErrorMsg("Brave blocks voice typing. Open in Chrome or Edge.");
        } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
          setErrorMsg("Could not capture voice. Try again.");
        }
        interimRef.current = "";
        setInterimText("");
        setListening(false);
      };

      rec.onend = () => {
        const leftover = interimRef.current.trim();
        if (leftover && leftover !== lastFinalDeltaHinglish && !lastFinalDeltaHinglish.endsWith(leftover)) {
          interimRef.current = "";
          onTranscriptRef.current(leftover);
        }
        interimRef.current = "";
        setInterimText("");
        setListening(false);
      };

      recognitionRef.current = rec;
      setListening(true);
      trackVoiceUsage("voice_tap");
      rec.start();
    } catch {
      setListening(false);
      setErrorMsg("Could not start microphone.");
    }
  };

  if (hidden && !listening) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={toggleListening}
        disabled={!supported}
        title={
          !supported
            ? "Voice typing requires Chrome"
            : listening
              ? "Tap to stop listening"
              : "Tap to speak notes"
        }
        className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          listening
            ? "bg-red-50 border-red-300 text-red-600 animate-pulse"
            : "bg-slate-50 hover:bg-emerald-50 border-slate-200 hover:border-emerald-300 text-emerald-700"
        }`}
        aria-label={listening ? "Stop voice input" : "Speak notes"}
      >
        {listening ? <Square size={12} className="fill-current" /> : <Mic size={15} />}
      </button>
      {interimText && (
        <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1 max-w-[240px] break-words text-right shadow-xs">
          {interimText}…
        </p>
      )}
      {errorMsg && (
        <p className="text-[10px] text-red-600 font-semibold bg-white/95 px-1.5 py-0.5 rounded shadow-xs">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
