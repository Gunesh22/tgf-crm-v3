import { normalizeProgramStates } from "../utils/pipelineEngine.js";
import { get as idbGet, set as idbSet } from "idb-keyval";

export const normalizePhone = (p) => String(p || '').replace(/\D/g, '');

export const INCOMING_PROGRAM_ID = "incoming";
export const INCOMING_PROGRAM_NAME = "Incoming Calls";
export const OUTGOING_PROGRAM_ID = "outgoing";
export const OUTGOING_PROGRAM_NAME = "Outgoing Calls";
export const DEFAULT_WHATSAPP_TEMPLATES = [];
export const DEFAULT_SOURCE_OPTIONS = ["Inbound", "Meta", "Google", "WhatsApp", "Website", "Referral", "Walk-in", "Event", "Other"];
export const DEFAULT_CALLED_FOR_OPTIONS = ["General Enquiry"];
export const DEFAULT_NOT_CONNECTED_STATUSES = ["Not Connected", "NA", "Busy", "Call Cut", "switched off", "Invalid Number", "Invalid No", "Called by mistake", "No Network", "wrong no.", "no answer", "Not Picked Up", "Not Attended", "Call Log Added", "Pending"];
export const DEFAULT_CONNECTED_STATUSES = ["Info Given", "Info given", "Interested", "Previous Program Pending", "Reg.Done", "reminder", "Reminder Given", "Reminder Pending", "Query", "Already Reg.d", "Next Time", "Next time", "Shivir done", "Not possible", "Not Interested", "Not interested"];
export const DEFAULT_SALES_OUTCOME_OPTIONS = [
  "Info Given",
  "Interested",
  "Previous Program Pending",
  "Next Time",
  "Not Interested",
  "Reg.Done",
  "Already Reg.d",
  "Shivir done"
];



// API FETCH HELPERS
export const fetchAPI = async (endpoint, method = "GET", body = null, extraOptions = {}) => {
  const options = {
    method,
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    ...extraOptions
  };
  if (body) options.body = JSON.stringify(body);
  
  try {
    const res = await fetch(endpoint, options);
    const text = await res.text();
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (e) {
        data = { error: `Server error (${res.status})` };
      }
    }
    if (res.status === 401) {
      if (typeof window !== "undefined" && !endpoint.includes('/api/auth/login')) {
        window.dispatchEvent(new CustomEvent('crm_unauthorized'));
      }
    }
    if (!res.ok) throw new Error(data.error || data.message || `API Error (${res.status})`);
    
    return data;
  } catch (error) {
    if (error?.name === "AbortError" || error?.message?.includes("aborted")) {
      // Ignore silent fetch aborts
    } else if (error?.message?.includes("Unauthorized") || error?.message?.includes("401")) {
      // Handled via session verification
    } else {
      console.error(`[API ERROR] ${endpoint}:`, error.message || error);
    }
    throw error;
  }
};


// CONTACTS API
export const getAssignedContacts = async (attenderId, options = {}) => {
  const { signal, attenderName, purpose = 'initial_mount', device = 'desktop', includeHistory = false } = options;
  const nameQuery = attenderName ? `&attenderName=${encodeURIComponent(attenderName)}` : '';
  const historyQuery = includeHistory ? '&includeHistory=true' : '';
  const tagQuery = `&purpose=${purpose}&device=${device}${historyQuery}`;
  return fetchAPI(`/api/contacts/get-assigned?attenderId=${attenderId}${nameQuery}${tagQuery}`, "GET", null, signal ? { signal } : {});
};

export const searchAttenderContacts = async (attenderId, query, limit = 50) => {
  return fetchAPI(`/api/contacts/search?attenderId=${attenderId}&search=${encodeURIComponent(query)}&limit=${limit}`);
};

export const globalSearchContacts = async (query) => {
  return fetchAPI(`/api/contacts/search?search=${encodeURIComponent(query)}&limit=100`);
};

export const updateCallLog = async (contactId, updates = {}, attenderId, attenderName, context = {}) => {
  const resolvedCalledFor = updates.calledFor || updates["Called For"] || context.calledFor || context["Called For"] || "";
  const { attenderId: _ignoredAttenderId, attenderName: _ignoredAttenderName, ...safeUpdates } = updates;
  return fetchAPI(`/api/contacts/log-call`, "POST", {
    contactId,
    status: safeUpdates.status,
    remark: safeUpdates.remark,
    callbackDate: safeUpdates.callbackDate,
    ...safeUpdates,
    attenderId,
    attenderName,
    calledFor: resolvedCalledFor
  });
};

export const undoCallLog = async (contactId, attenderId, historyId) => {
  return fetchAPI(`/api/contacts/undo-call`, "POST", { contactId, attenderId, historyId });
};

export const importContacts = async (arg1, arg2, arg3, arg4) => {
  let contactsList = [];
  let programId = "";
  let programName = "";
  let tags = [];

  if (Array.isArray(arg1)) {
    contactsList = arg1;
  } else if (Array.isArray(arg3)) {
    programId = arg1;
    programName = arg2;
    contactsList = arg3;
    tags = arg4 || [];
  } else {
    contactsList = arg1 || [];
  }

  const enriched = contactsList.map(c => {
    const leadOrigin = c.leadOrigin || c.original_source || c.originalSource || "";
    const currentSource = c.source || c.currentSource || c.callSource || c.Source || "";
    return {
      ...c,
      programId: c.programId || programId,
      leadOrigin,
      source: currentSource,
      tags: c.tags || tags
    };
  });

  const res = await fetchAPI(`/api/contacts/import-bulk`, "POST", { contacts: enriched });
  return (res.upsertedCount || 0) + (res.matchedCount || 0);
};

// ADMIN API
export const reassignContactsBetweenAttenders = async (fromId, toId, programId, status, count) => {
  return fetchAPI(`/api/admin/reassign`, "POST", { fromId, toId, programId, status, count });
};

export const reassignContactsToPool = async (fromId, programId, status, count) => {
  return fetchAPI(`/api/admin/reassign`, "POST", { fromId, toId: "pool", programId, status, count });
};

export const getProgramContactStats = async (programId) => {
  try {
    const res = await fetchAPI(`/api/admin/stats${programId ? `?programId=${encodeURIComponent(programId)}` : ''}`);
    return res.stats || {};
  } catch (e) {
    return {};
  }
};

// ============================================
// ATTENDERS & PROGRAMS BACKEND INTEGRATION
// ============================================
const SETTINGS_CACHE_KEY = "crm_settings_options_cache";
let settingsCache = null;
let settingsFetchPromise = null;
const settingsListeners = new Set();

export const subscribeToSettingsOptions = (callback) => {
  if (typeof callback !== "function") return () => {};
  settingsListeners.add(callback);
  if (settingsCache) {
    try {
      callback(settingsCache);
    } catch (e) {}
  }
  return () => {
    settingsListeners.delete(callback);
  };
};

const notifySettingsListeners = (data) => {
  if (!data) return;
  settingsListeners.forEach(cb => {
    try {
      cb(data);
    } catch (e) {
      console.error("Settings listener error:", e);
    }
  });
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent("crm_settings_updated", { detail: data }));
    } catch (e) {}
  }
};

let settingsSyncedInSession = false;

export const __resetSettingsCacheForTesting = () => {
  settingsCache = null;
  settingsFetchPromise = null;
  settingsSyncedInSession = false;
  try {
    const localSettings = typeof window !== "undefined" ? localStorage.getItem(SETTINGS_CACHE_KEY) : (globalThis?.localStorage ? globalThis.localStorage.getItem(SETTINGS_CACHE_KEY) : null);
    if (localSettings) {
      settingsCache = JSON.parse(localSettings);
      if (settingsCache && !settingsCache.salesOutcomeOptions) {
        settingsCache.salesOutcomeOptions = DEFAULT_SALES_OUTCOME_OPTIONS;
      }
    }
  } catch (e) {}
};

// Initialize settingsCache immediately from persistent local cache if present
try {
  const localSettings = typeof window !== "undefined" ? localStorage.getItem(SETTINGS_CACHE_KEY) : null;
  if (localSettings) {
    settingsCache = JSON.parse(localSettings);
    if (settingsCache && !settingsCache.salesOutcomeOptions) {
      settingsCache.salesOutcomeOptions = DEFAULT_SALES_OUTCOME_OPTIONS;
    }
  }
} catch (e) {}

const applyDynamicOptions = async (data) => {
  if (!data) return;
  try {
    const utils = await import("../features/attender/utils.js");
    if (utils && utils.updateDynamicOptions) {
      utils.updateDynamicOptions(data);
    }
  } catch (e) {}
};

// Immediately apply local cached settings on startup for instant 0ms availability
if (settingsCache) {
  applyDynamicOptions(settingsCache);
}

const getTemporaryFallbackSettings = () => ({
  statusOptions: [...DEFAULT_CONNECTED_STATUSES, ...DEFAULT_NOT_CONNECTED_STATUSES],
  salesOutcomeOptions: DEFAULT_SALES_OUTCOME_OPTIONS,
  connectedStatuses: DEFAULT_CONNECTED_STATUSES,
  notConnectedStatuses: DEFAULT_NOT_CONNECTED_STATUSES,
  sourceOptions: DEFAULT_SOURCE_OPTIONS,
  leadOriginOptions: DEFAULT_SOURCE_OPTIONS,
  currentSourceOptions: DEFAULT_SOURCE_OPTIONS,
  calledForOptions: DEFAULT_CALLED_FOR_OPTIONS,
  whatsappTemplates: DEFAULT_WHATSAPP_TEMPLATES,
  attemptingCallThreshold: 3,
  revision: 1
});

const fetchAndSyncSettings = async (forceFull = false) => {
  try {
    let url = `/api/admin/settings`;
    const cachedRevision = (!forceFull && settingsCache && typeof settingsCache.revision === 'number')
      ? settingsCache.revision
      : null;

    if (cachedRevision !== null) {
      url += `?sinceRevision=${encodeURIComponent(cachedRevision)}`;
    }

    const res = await fetchAPI(url);
    if (res && res.success) {
      if (res.modified === false) {
        // Nothing changed on server!
        if (typeof res.revision === 'number' && settingsCache) {
          settingsCache.revision = res.revision;
        }
        settingsSyncedInSession = true;
        return settingsCache;
      }

      // Fields changed or initial full settings payload
      if (res.data && typeof res.data === 'object') {
        const incoming = res.data;
        const base = settingsCache || {};

        // Merge ONLY the returned fields into cached settings
        const merged = {
          ...base,
          ...incoming,
          revision: typeof res.revision === 'number' ? res.revision : (incoming.revision || base.revision || 1),
          updatedAt: res.updatedAt || incoming.updatedAt || base.updatedAt || new Date().toISOString()
        };

        if (!merged.salesOutcomeOptions) {
          merged.salesOutcomeOptions = DEFAULT_SALES_OUTCOME_OPTIONS;
        }

        settingsCache = merged;
        settingsSyncedInSession = true;

        try {
          if (typeof window !== "undefined") {
            localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
          }
        } catch (e) {}

        await applyDynamicOptions(merged);
        notifySettingsListeners(merged);
        return merged;
      }
    }
  } catch (e) {
    const isAuthError = e?.message?.includes("Unauthorized") || e?.message?.includes("401");
    if (!isAuthError) {
      console.error("Failed to sync settings from DB, using fallback/cache", e);
    }
    // 401 HANDLING:
    // If request returns 401 (e.g. before login), DO NOT permanently store static fallback settings.
    // Do not poison the cache. Do not set settingsSyncedInSession = true.
    if (isAuthError) {
      if (settingsCache) return settingsCache;
      return getTemporaryFallbackSettings();
    }
  } finally {
    settingsFetchPromise = null;
  }

  if (settingsCache) return settingsCache;
  return getTemporaryFallbackSettings();
};

export const getSettingsOptions = async (opts = {}) => {
  const forceRefresh = Boolean(opts && opts.forceRefresh);
  const forceFull = Boolean(opts && opts.forceFull);

  if (forceRefresh || forceFull) {
    return fetchAndSyncSettings(forceFull);
  }

  if (settingsFetchPromise) {
    return settingsFetchPromise;
  }

  // If already synced during this active session and cache exists, return in 0ms
  if (settingsSyncedInSession && settingsCache) {
    applyDynamicOptions(settingsCache);
    return settingsCache;
  }

  settingsFetchPromise = fetchAndSyncSettings(false);
  return settingsFetchPromise;
};

export const updateCallCenterOptions = async (options) => {
  const previousSnapshot = settingsCache ? JSON.parse(JSON.stringify(settingsCache)) : null;

  // Optimistically update memory and local cache before API call for instant 0ms UI response
  if (settingsCache) {
    settingsCache = { ...settingsCache, ...options };
  } else {
    settingsCache = { ...options };
  }
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(settingsCache));
    }
  } catch (e) {}
  await applyDynamicOptions(settingsCache);
  notifySettingsListeners(settingsCache);

  try {
    const res = await fetchAPI(`/api/admin/settings`, "POST", options);
    if (res && res.data) {
      const updated = {
        ...settingsCache,
        ...res.data,
        revision: typeof res.revision === 'number' ? res.revision : (res.data.revision || settingsCache?.revision || 1)
      };
      settingsCache = updated;
      settingsSyncedInSession = true;
      try {
        if (typeof window !== "undefined") {
          localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(updated));
        }
      } catch (e) {}
      await applyDynamicOptions(updated);
      notifySettingsListeners(updated);
    }
    return res;
  } catch (err) {
    // Rollback optimistic update on failure so cache doesn't retain un-persisted state
    if (previousSnapshot) {
      settingsCache = previousSnapshot;
      try {
        if (typeof window !== "undefined") {
          localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(previousSnapshot));
        }
      } catch (e) {}
      await applyDynamicOptions(previousSnapshot);
      notifySettingsListeners(previousSnapshot);
    }
    throw err;
  }
};

export const getAttenders = async () => {
  try {
    const res = await fetchAPI(`/api/admin/attenders`);
    if (res && res.data && Array.isArray(res.data) && res.data.length > 0) {
      localStorage.setItem("admin_attenders_cache", JSON.stringify(res.data));
      return res.data;
    }
  } catch (e) {
    if (!e?.message?.includes("Unauthorized") && !e?.message?.includes("401")) {
      console.error("Failed to fetch fresh attenders, falling back to cache", e);
    }
  }
  try {
    const cached = localStorage.getItem("admin_attenders_cache");
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {}
  return [];
};

export const createAttender = async (name, password, options = {}) => {
  return fetchAPI(`/api/admin/attenders`, "POST", { name, password, ...options });
};

export const updateAttender = async (id, updates) => {
  return fetchAPI(`/api/admin/attenders`, "PUT", { id, ...(typeof updates === 'object' ? updates : {}) });
};

export const deleteAttender = async (id) => {
  return fetchAPI(`/api/admin/attenders?id=${encodeURIComponent(id)}`, "DELETE");
};

export const getAttenderContactCount = async (attenderId) => {
  if (!attenderId) return 0;
  try {
    const res = await fetchAPI(`/api/admin/attenders?countId=${encodeURIComponent(attenderId)}`);
    return typeof res?.count === 'number' ? res.count : 0;
  } catch (e) {
    if (!e?.message?.includes("Unauthorized") && !e?.message?.includes("401")) {
      console.error("Failed to fetch attender contact count", e);
    }
    return 0;
  }
};

export const getPrograms = async () => {
  try {
    const cached = localStorage.getItem("admin_programs_cache");
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        fetchAPI(`/api/admin/programs`).then(res => {
          if (res.data) localStorage.setItem("admin_programs_cache", JSON.stringify(res.data));
        }).catch(() => {});
        return parsed;
      }
    }
    const res = await fetchAPI(`/api/admin/programs`);
    if (res.data) localStorage.setItem("admin_programs_cache", JSON.stringify(res.data));
    return res.data || [];
  } catch (e) {
    if (!e?.message?.includes("Unauthorized") && !e?.message?.includes("401")) {
      console.error("Failed to fetch programs", e);
    }
    return [];
  }
};


export const createProgram = async (name) => {
  const res = await fetchAPI(`/api/admin/programs`, "POST", { name });
  return res.id || (res.data && res.data.id) || "prog_" + Date.now();
};

export const deleteProgram = async (id) => {
  return fetchAPI(`/api/admin/programs?id=${encodeURIComponent(id)}`, "DELETE");
};

export const getProgramChunkContacts = async () => [];
export const remapProgramContacts = async () => {};
export const getProgramCallLogs = async () => [];

export const getRegistrationMonths = async () => [];
export const getActiveCacheMonths = async () => [];
export const getLockedMonthlyReports = async () => [];

const memoryCache = new Map();

function createLightweightCache(contacts) {
  if (!Array.isArray(contacts)) return [];
  return contacts.map(c => {
    if (!c) return c;
    const history = Array.isArray(c.history) ? c.history.slice(-50) : [];
    return {
      ...c,
      history
    };
  });
}

export function safeSetLocalStorage(key, data) {
  try {
    const lightweight = createLightweightCache(data);
    const serialized = JSON.stringify(lightweight);
    localStorage.setItem(key, serialized);
  } catch (err) {
    if (err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014 || String(err).includes('quota'))) {
      try {
        const keys = Object.keys(localStorage);
        for (const k of keys) {
          if ((k.startsWith('attender_call_logs_') || k.startsWith('all_call_logs_') || k.startsWith('registrations_cache_')) && k !== key) {
            localStorage.removeItem(k);
          }
        }
        const lightweight = createLightweightCache(data);
        localStorage.setItem(key, JSON.stringify(lightweight));
      } catch (retryErr) {
        // Silently handle if storage is full or disabled
      }
    }
  }
}

export const subscribeToCallLogs = (attenderId, nameOrCb, cbOrErr, optionalErr) => {
  if (!attenderId) return () => {};

  const attenderName = typeof nameOrCb === 'string' ? nameOrCb : (typeof attenderId === 'string' ? attenderId : '');
  const callback = typeof nameOrCb === 'function' ? nameOrCb : (typeof cbOrErr === 'function' ? cbOrErr : () => {});
  const onError = typeof cbOrErr === 'function' && typeof nameOrCb === 'string' ? cbOrErr : optionalErr;

  let isSubscribed = true;
  const controller = new AbortController();
  let lastDataJson = null;
  const cacheKey = `attender_call_logs_${attenderId}`;

  const normalizeList = (list) => {
    if (!Array.isArray(list)) return [];
    return list.map(c => normalizeProgramStates(c));
  };

  // 1. INSTANT 0ms RENDERING FROM IN-MEMORY CACHE OR LOCAL STORAGE
  let cacheLoaded = false;
  
  if (memoryCache.has(attenderId)) {
    const cachedMemory = memoryCache.get(attenderId);
    if (Array.isArray(cachedMemory) && cachedMemory.length > 0) {
      const normMem = normalizeList(cachedMemory);
      lastDataJson = JSON.stringify(normMem);
      callback(normMem);
      cacheLoaded = true;
    }
  }

  if (!cacheLoaded) {
    try {
      const cachedData = localStorage.getItem(cacheKey);
      if (cachedData) {
        const parsed = JSON.parse(cachedData);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const normParsed = normalizeList(parsed);
          lastDataJson = JSON.stringify(normParsed);
          callback(normParsed);
          cacheLoaded = true;
        }
      }
    } catch (e) {
    }
  }

  // 2. INITIAL NETWORK FETCH FROM MONGODB API (Runs ONCE on mount)
  const fetchLogs = async () => {
    if (!isSubscribed || controller.signal.aborted) return;
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const res = await getAssignedContacts(attenderId, { signal: controller.signal, attenderName, purpose: 'initial_mount', device: 'desktop' });
      if (isSubscribed && !controller.signal.aborted) {
        const rawData = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        const data = normalizeList(rawData);
        memoryCache.set(attenderId, data);

        const newJson = JSON.stringify(data);
        if (newJson !== lastDataJson) {
          lastDataJson = newJson;
          safeSetLocalStorage(cacheKey, data);
          callback(data);
        }
      }
    } catch (e) {
      if (e?.name === "AbortError" || e?.message?.includes("aborted") || controller.signal.aborted) {
        return;
      }
      console.error("[subscribeToCallLogs error]", e);
      if (isSubscribed) {
        if (!cacheLoaded) {
          const mem = memoryCache.get(attenderId) || [];
          callback(mem);
        }
        if (onError && !cacheLoaded) {
          onError(e);
        }
      }
    }
  };
  
  fetchLogs(); // Initial load from MongoDB on mount

  return () => {
    isSubscribed = false;
    controller.abort();
  };
};

/**
 * Shared IndexedDB master-store delta sync helper.
 * Stores one canonical list keyed by document ID + `syncedAt` timestamp,
 * fetching only records updated after `syncedAt` on subsequent loads.
 */
async function syncMasterCollection({
  cacheKey,
  buildUrl,
  getId,
  forceRefresh = false,
  isActive,
  onUpdate,
  onError,
}) {
  let cachedItems = [];
  let syncedAt = null;
  let hasCached = false;

  if (!forceRefresh) {
    try {
      const cached = await idbGet(cacheKey);
      if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
        cachedItems = cached.items;
        syncedAt = cached.syncedAt || null;
        hasCached = true;
        if (isActive()) onUpdate(cachedItems, false);
      }
    } catch {
      // Ignore IndexedDB read failure and fall back to full network sync
    }
  }

  if (!isActive()) return;

  try {
    const useDelta = !forceRefresh && cachedItems.length > 0 && Boolean(syncedAt);
    const url = buildUrl(useDelta ? syncedAt : null, 1);
    const res = await fetchAPI(url);
    if (!isActive()) return;

    let incoming = Array.isArray(res?.data) ? res.data : [];
    const deletedSet = new Set(Array.isArray(res?.deletedIds) ? res.deletedIds.map(String) : []);
    const nextSyncedAt = res?.syncedAt || new Date().toISOString();

    if (!useDelta && res?.pagination?.hasNextPage && res?.pagination?.totalPages > 1) {
      for (let p = 2; p <= res.pagination.totalPages; p++) {
        if (!isActive()) return;
        const pageRes = await fetchAPI(buildUrl(null, p));
        if (Array.isArray(pageRes?.data) && pageRes.data.length > 0) {
          incoming = incoming.concat(pageRes.data);
        } else {
          break;
        }
      }
    }

    let merged;
    if (useDelta) {
      const byId = new Map();
      for (const item of cachedItems) {
        const key = getId(item);
        if (key && !deletedSet.has(key)) byId.set(key, item);
      }
      for (const item of incoming) {
        const key = getId(item);
        if (key && !deletedSet.has(key)) byId.set(key, item);
      }
      merged = Array.from(byId.values()).sort((a, b) => {
        const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
        const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
        return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
      });
    } else {
      merged = incoming;
    }

    idbSet(cacheKey, { items: merged, syncedAt: nextSyncedAt }).catch(() => {});
    onUpdate(merged, true);
  } catch (e) {
    if (onError) onError(e, hasCached);
  }
}

export const subscribeToAllCallLogs = (programId, month, callback, forceRefresh = false, includeHistory = true) => {
  let isSubscribed = true;
  const cacheKey = `all_call_logs_master_v1`;
  const historyParam = includeHistory ? '&includeHistory=true' : '';

  syncMasterCollection({
    cacheKey,
    buildUrl: (updatedAfter, page = 1) =>
      updatedAfter
        ? `/api/contacts/search?updatedAfter=${encodeURIComponent(updatedAfter)}&page=${page}&limit=15000${historyParam}`
        : `/api/contacts/search?page=${page}&limit=15000${historyParam}`,
    getId: (c) => String(c._id || c.id || c.contactId || ''),
    forceRefresh,
    isActive: () => isSubscribed,
    onUpdate: (data, isServerFresh) => callback(data, isServerFresh),
    onError: (e) => {
      if (!e?.message?.includes("Unauthorized") && !e?.message?.includes("401")) {
        console.error("[subscribeToAllCallLogs delta sync error]", e);
      }
    },
  });

  return () => {
    isSubscribed = false;
  };
};

export const subscribeToRegistrations = (programId, month, callback, forceRefresh = false) => {
  let isSubscribed = true;
  if (typeof month === 'function') {
    forceRefresh = Boolean(callback);
    callback = month;
  }
  const cacheKey = `registrations_master_v1`;

  syncMasterCollection({
    cacheKey,
    buildUrl: (updatedAfter) =>
      updatedAfter
        ? `/api/registrations?updatedAfter=${encodeURIComponent(updatedAfter)}&limit=15000`
        : `/api/registrations?limit=15000`,
    getId: (r) => String(r._id || r.id || r.registrationId || ''),
    forceRefresh,
    isActive: () => isSubscribed,
    onUpdate: (data) => callback(data),
    onError: (e, hasCached) => {
      if (isSubscribed && !hasCached) callback([]);
      if (!e?.message?.includes("Unauthorized") && !e?.message?.includes("401")) {
        console.error("[subscribeToRegistrations delta sync error]", e);
      }
    },
  });

  return () => {
    isSubscribed = false;
  };
};

export const addIncomingCallLog = async (attenderId, attenderName, updates = {}, programId = "incoming", programName = "Incoming Calls") => {
  const payload = {
    attenderId,
    attenderName,
    programId,
    programName,
    ...updates
  };
  const res = await fetchAPI(`/api/contacts/create-incoming`, "POST", payload);
  if (res && typeof res === 'object') {
    res.id = res.contactId || res.id;
  }
  return res;
};

export const overridePipelineStage = async (contactId, newStage, attenderId, attenderName, role = "attender", reason = "", program = "", queryStatus = "") => {
  const payload = {
    contactId,
    newStage,
    changedByAttenderId: attenderId,
    changedBy: attenderName,
    role,
    reason,
    program,
    queryStatus
  };
  return fetchAPI(`/api/contacts/override-stage`, "POST", payload);
};

export const ensureIncomingProgram = async () => {};
export const ensureOutgoingProgram = async () => {};
export const getActiveTags = async () => [];
export const checkGlobalDuplicate = async (phone, excludeId = null) => {
  if (!phone) return null;
  const cleanPhone = String(phone).replace(/\D/g, "");
  if (cleanPhone.length < 10) return null;
  const last10 = cleanPhone.slice(-10);

  // 1. INSTANT 0ms DUP CHECK FROM LOCAL CACHE
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('attender_call_logs_') || k.startsWith('all_call_logs_'));
    for (const key of keys) {
      const cached = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(cached)) {
        const localMatch = cached.find(m => {
          if (excludeId && (m.id === excludeId || m._id === excludeId)) return false;
          const p = String(m.Phone || m.phone || m.Mobile || m.mobile || "").replace(/\D/g, "");
          return p.endsWith(last10);
        });
        if (localMatch) {
          return {
            count: 1,
            allTags: Array.isArray(localMatch.tags) ? localMatch.tags : (localMatch.Tags ? [localMatch.Tags] : []),
            matches: [localMatch],
            first: localMatch,
            programName: localMatch.programName || localMatch.programId
          };
        }
      }
    }
  } catch (e) {}

  // 2. ULTRA-FAST GLOBAL DATABASE QUERY (<20ms)
  try {
    const url = `/api/contacts/check-duplicate?phone=${encodeURIComponent(last10)}${excludeId ? `&excludeId=${encodeURIComponent(excludeId)}` : ''}`;
    const res = await fetchAPI(url);
    if (res && res.success && res.matches && res.matches.length > 0) {
      return res;
    }
    return null;
  } catch (err) {
    console.error("[checkGlobalDuplicate error]", err);
    return null;
  }
};

export const syncGhlTagsForLead = async (contactId, phone, ghlTags = null) => {
  if (!contactId && !phone) return null;
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
  if (!contactId && (!last10 || last10.length < 10)) return null;

  try {
    const res = await fetchAPI('/api/contacts/sync-ghl-tags', 'POST', {
      contactId: contactId || null,
      phone: last10 || phone,
      ghlTags: Array.isArray(ghlTags) ? ghlTags : null
    });
    return res;
  } catch (err) {
    console.warn('[syncGhlTagsForLead error]', err);
    return null;
  }
};

// Database-backed Admin Authentication & Security
export const setAdminPassword = async (newPassword, currentPassword) => {
  return fetchAPI(`/api/admin/admin-auth`, "POST", {
    action: "change-password",
    currentPassword,
    newPassword
  });
};

export const generateRandomPassword = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

export const findMatchingAttenderState = (attenderStates, attenderId, attenderName) => {
  if (!attenderStates || typeof attenderStates !== "object") return null;
  if (attenderId && attenderStates[attenderId]) return attenderStates[attenderId];
  
  const keys = Object.keys(attenderStates);
  if (attenderId) {
    const keyMatch = keys.find(k => k.toLowerCase() === String(attenderId).toLowerCase());
    if (keyMatch) return attenderStates[keyMatch];
  }
  if (attenderName) {
    const nameMatch = keys.find(k => {
      const st = attenderStates[k];
      return st && st.attenderName && String(st.attenderName).toLowerCase().trim() === String(attenderName).toLowerCase().trim();
    });
    if (nameMatch) return attenderStates[nameMatch];
  }
  return null;
};
export const combineContactHistories = (h1 = [], h2 = []) => {
  const result = [];
  const seenCallIds = new Set();
  const seenKeys = new Set();
  const add = (entry) => {
    if (!entry || typeof entry !== "object") return;
    const callId = entry.callId ? String(entry.callId).trim() : "";
    const ts = String(entry.timestamp || entry.date || entry.createdAt || "").trim();
    const remark = String(entry.remark || entry.queryDetails || "").trim().toLowerCase();
    const status = String(entry.status || "").trim().toLowerCase();
    const att = String(entry.attenderName || entry.attenderId || "").trim().toLowerCase();
    const key = `${ts}|${att}|${status}|${remark}`;
    if (callId && seenCallIds.has(callId)) return;
    if (ts && seenKeys.has(key)) return;
    if (callId) seenCallIds.add(callId);
    if (ts) seenKeys.add(key);
    result.push(entry);
  };
  (Array.isArray(h1) ? h1 : []).forEach(add);
  (Array.isArray(h2) ? h2 : []).forEach(add);
  return result;
};
export const isLeadShared = () => false;
export const assignContactsToAttender = async () => {};
export const claimContact = async () => {};
export const removeAttenderFromContact = async () => {};
export const claimCRMContact = async () => {};
export function updateLocalContactCache(contact) {
  if (!contact || typeof contact !== 'object') return;
  const normalized = normalizeProgramStates(contact);
  const contactId = String(normalized._id || normalized.id || "");
  const phone = String(normalized.Phone || normalized.phone || normalized.Mobile || normalized.mobile || "");

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("attender_call_logs_")) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          let modified = false;
          const newList = list.map(item => {
            const iId = String(item._id || item.id || "");
            const iPhone = String(item.Phone || item.phone || item.Mobile || item.mobile || "");
            if ((contactId && iId === contactId) || (phone && iPhone === phone)) {
              modified = true;
              return { ...item, ...normalized };
            }
            return item;
          });
          if (modified) {
            safeSetLocalStorage(key, newList);
          }
        }
      }
    }
  } catch (e) {
    console.warn("[DB Cache Sync Error]", e);
  }
}

export const getSingleContact = async (contactIdOrPhone) => {
  if (!contactIdOrPhone) return null;
  try {
    const cleanStr = String(contactIdOrPhone).trim();
    const isPhone = /^\+?\d{7,15}$/.test(cleanStr.replace(/[\s-]/g, ''));
    const param = isPhone ? `phone=${encodeURIComponent(cleanStr)}` : `id=${encodeURIComponent(cleanStr)}`;
    const res = await fetchAPI(`/api/contacts/get-single?${param}`);
    if (res && res.success && res.data) {
      const norm = normalizeProgramStates(res.data);
      updateLocalContactCache(norm);
      return norm;
    }
    return null;
  } catch (err) {
    console.error(`[DB] Failed to fetch single contact:`, err);
    return null;
  }
};

export const fetchFreshSharedLead = async (row, attenderId, attenderName, force = false) => {
  const contactId = row?.id || row?.contactId || row?._id;
  const phone = row?.Phone || row?.phone || row?.Mobile || row?.mobile;
  if (!contactId && !phone) return null;
  return getSingleContact(contactId || phone);
};
