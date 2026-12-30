function getApiUrl() {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return `${window.location.origin}/api/tejsevak`;
    }
  }
  return "https://tgf-crm-v3.vercel.app/api/tejsevak";
}

function getStoredUserName() {
  try {
    const raw = localStorage.getItem("tgf_user") || localStorage.getItem("user");
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    return String(parsed?.name || parsed?.username || "").trim();
  } catch {
    return "";
  }
}

export function trackVoiceUsage(event, explicitName) {
  try {
    const attenderName = String(explicitName || getStoredUserName() || "").trim();
    if (!attenderName) return;
    fetch(getApiUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "voiceUsage",
        source: "tgf_crm",
        attenderName,
        event,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

export async function fetchVoiceUsage() {
  try {
    const res = await fetch(`${getApiUrl()}?action=voiceUsage`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}
