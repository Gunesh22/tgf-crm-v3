// scripts/export-today.js
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB_NAME || 'tgf_crm';
const dumpRoot = path.resolve(__dirname, '../../db_dump');

// Compute today's date in Asia/Kolkata (+05:30)
const nowIstStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
const START_ISO = `${nowIstStr}T00:00:00+05:30`;
const END_ISO = `${nowIstStr}T23:59:59.999+05:30`;
const START_MS = new Date(START_ISO).getTime();
const END_MS = new Date(END_ISO).getTime();

const todayDir = path.join(dumpRoot, `today_${nowIstStr}`);

function parseTs(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && typeof v.seconds === 'number') {
    return v.seconds * 1000;
  }
  return null;
}

function inRange(v) {
  const t = parseTs(v);
  return t !== null && t >= START_MS && t <= END_MS;
}

function isRegistrationToday(reg) {
  if (!reg) return false;
  return (
    inRange(reg.createdAt) ||
    inRange(reg.updatedAt) ||
    inRange(reg.evidence?.timestamp) ||
    inRange(reg.timestamp) ||
    inRange(reg.date)
  );
}

function isContactToday(ct) {
  if (!ct) return false;
  if (inRange(ct.createdAt) || inRange(ct.updatedAt) || inRange(ct.lastCalledAt)) {
    return true;
  }
  if (
    Array.isArray(ct.history) &&
    ct.history.some((h) => h && (inRange(h.timestamp) || inRange(h.createdAt) || inRange(h.date)))
  ) {
    return true;
  }
  if (
    ct.attenderStates &&
    typeof ct.attenderStates === 'object' &&
    Object.values(ct.attenderStates).some(
      (s) => s && (inRange(s.lastCalledAt) || inRange(s.updatedAt) || inRange(s.firstCalledAt))
    )
  ) {
    return true;
  }
  return false;
}

async function exportToday() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI is not defined in environment');
  }

  fs.mkdirSync(todayDir, { recursive: true });

  console.log(`Connecting to MongoDB (${DB_NAME}) for ${nowIstStr} (IST)...`);
  const client = new MongoClient(MONGODB_URI);
  await client.connect();

  try {
    const db = client.db(DB_NAME);

    const [allRegs, allContacts, attenders, settings, programs] = await Promise.all([
      db.collection('registrations').find({}).toArray(),
      db.collection('contacts').find({}).toArray(),
      db.collection('attenders').find({}).toArray(),
      db.collection('settings').find({}).toArray(),
      db.collection('programs').find({}).toArray(),
    ]);

    const todayRegs = allRegs.filter(isRegistrationToday);
    const todayRegContactIds = new Set(
      todayRegs.map((r) => String(r.contactId || r.leadId || r.contact_id || '').trim()).filter(Boolean)
    );

    const todayContacts = allContacts.filter(
      (ct) => isContactToday(ct) || todayRegContactIds.has(String(ct._id)) || (ct.id && todayRegContactIds.has(String(ct.id)))
    );

    const collections = {
      registrations: todayRegs,
      contacts: todayContacts,
      attenders,
      settings,
      programs,
    };

    const counts = Object.fromEntries(
      Object.entries(collections).map(([k, v]) => [k, v.length])
    );

    for (const [colName, docs] of Object.entries(collections)) {
      const filePath = path.join(todayDir, `${colName}.json`);
      fs.writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf-8');
      const sizeMB = (fs.statSync(filePath).size / (1024 * 1024)).toFixed(2);
      console.log(`  ✓ Saved today_${nowIstStr}/${colName}.json (${docs.length} records, ${sizeMB} MB)`);
    }

    const combinedPayload = {
      exportedAt: new Date().toISOString(),
      database: DB_NAME,
      period: {
        label: `Today (${nowIstStr})`,
        start: START_ISO,
        end: END_ISO,
        timezone: 'Asia/Kolkata',
      },
      counts,
      collections,
    };

    const combinedPath = path.join(dumpRoot, `today_${nowIstStr}_all_data.json`);
    fs.writeFileSync(combinedPath, JSON.stringify(combinedPayload, null, 2), 'utf-8');
    const combinedSizeMB = (fs.statSync(combinedPath).size / (1024 * 1024)).toFixed(2);
    console.log(`  ✓ Saved today_${nowIstStr}_all_data.json (${combinedSizeMB} MB)`);
    console.log(`\nToday's registrations (${nowIstStr}): ${todayRegs.length}`);
    if (todayRegs.length > 0) {
      console.log(
        'Registrations summary:',
        JSON.stringify(
          todayRegs.map((r) => ({
            name: r.name,
            calledFor: r.calledFor,
            attenderId: r.attenderId,
            leadOwner: r.leadOwner,
            createdAt: r.createdAt,
            evidenceTs: r.evidence?.timestamp,
          })),
          null,
          2
        )
      );
    }
  } finally {
    await client.close();
  }
}

exportToday().catch((err) => {
  console.error("Today's export failed:", err);
  process.exit(1);
});
