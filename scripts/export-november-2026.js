// scripts/export-november-2026.js
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB_NAME || 'tgf_crm';
const dumpRoot = path.resolve(__dirname, '../../db_dump');
const novDir = path.join(dumpRoot, 'november_2026');

const NOV_START_ISO = '2026-11-01T00:00:00+05:30';
const NOV_END_ISO = '2026-11-30T23:59:59.999+05:30';
const NOV_START_MS = new Date(NOV_START_ISO).getTime();
const NOV_END_MS = new Date(NOV_END_ISO).getTime();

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

function inNov(v) {
  const t = parseTs(v);
  return t !== null && t >= NOV_START_MS && t <= NOV_END_MS;
}

function isRegistrationInNov(reg) {
  if (!reg) return false;
  return (
    inNov(reg.createdAt) ||
    inNov(reg.updatedAt) ||
    inNov(reg.evidence?.timestamp) ||
    inNov(reg.timestamp) ||
    inNov(reg.date)
  );
}

function isContactInNov(ct) {
  if (!ct) return false;
  if (inNov(ct.createdAt) || inNov(ct.updatedAt) || inNov(ct.lastCalledAt)) {
    return true;
  }
  if (
    Array.isArray(ct.history) &&
    ct.history.some((h) => h && (inNov(h.timestamp) || inNov(h.createdAt) || inNov(h.date)))
  ) {
    return true;
  }
  if (
    ct.attenderStates &&
    typeof ct.attenderStates === 'object' &&
    Object.values(ct.attenderStates).some(
      (s) => s && (inNov(s.lastCalledAt) || inNov(s.updatedAt) || inNov(s.firstCalledAt))
    )
  ) {
    return true;
  }
  return false;
}

async function exportNovember() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI is not defined in environment');
  }

  fs.mkdirSync(novDir, { recursive: true });

  console.log(`Connecting to MongoDB (${DB_NAME})...`);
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

    const novRegs = allRegs.filter(isRegistrationInNov);
    const novRegContactIds = new Set(
      novRegs.map((r) => String(r.contactId || r.leadId || r.contact_id || '').trim()).filter(Boolean)
    );

    const novContacts = allContacts.filter(
      (ct) => isContactInNov(ct) || novRegContactIds.has(String(ct._id)) || (ct.id && novRegContactIds.has(String(ct.id)))
    );

    const collections = {
      registrations: novRegs,
      contacts: novContacts,
      attenders,
      settings,
      programs,
    };

    const counts = Object.fromEntries(
      Object.entries(collections).map(([k, v]) => [k, v.length])
    );

    for (const [colName, docs] of Object.entries(collections)) {
      const filePath = path.join(novDir, `${colName}.json`);
      fs.writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf-8');
      const sizeMB = (fs.statSync(filePath).size / (1024 * 1024)).toFixed(2);
      console.log(`  ✓ Saved november_2026/${colName}.json (${docs.length} records, ${sizeMB} MB)`);
    }

    const combinedPayload = {
      exportedAt: new Date().toISOString(),
      database: DB_NAME,
      period: {
        label: 'November 2026',
        start: NOV_START_ISO,
        end: NOV_END_ISO,
        timezone: 'Asia/Kolkata',
      },
      counts,
      collections,
    };

    const combinedPath = path.join(dumpRoot, 'november_2026_all_data.json');
    fs.writeFileSync(combinedPath, JSON.stringify(combinedPayload, null, 2), 'utf-8');
    const combinedSizeMB = (fs.statSync(combinedPath).size / (1024 * 1024)).toFixed(2);
    console.log(`  ✓ Saved november_2026_all_data.json (${combinedSizeMB} MB)`);
  } finally {
    await client.close();
  }
}

exportNovember().catch((err) => {
  console.error('November export failed:', err);
  process.exit(1);
});
