// scripts/export-oct-nov-2026.js
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB_NAME || 'tgf_crm';
const dumpRoot = path.resolve(__dirname, '../../db_dump');
const outDir = path.join(dumpRoot, 'oct_nov_2026');

const START_ISO = '2026-10-01T00:00:00+05:30';
const END_ISO = '2026-11-30T23:59:59.999+05:30';
const START_MS = new Date(START_ISO).getTime();
const END_MS = new Date(END_ISO).getTime();

function parseTs(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && typeof v.seconds === 'number') return v.seconds * 1000;
  return null;
}

function inRange(v) {
  const t = parseTs(v);
  return t !== null && t >= START_MS && t <= END_MS;
}

function isRegInRange(reg) {
  if (!reg) return false;
  return (
    inRange(reg.createdAt) ||
    inRange(reg.updatedAt) ||
    inRange(reg.evidence?.timestamp) ||
    inRange(reg.timestamp) ||
    inRange(reg.date)
  );
}

function isContactInRange(ct) {
  if (!ct) return false;
  if (inRange(ct.createdAt) || inRange(ct.updatedAt) || inRange(ct.lastCalledAt)) return true;
  if (Array.isArray(ct.history) && ct.history.some((h) => h && (inRange(h.timestamp) || inRange(h.createdAt) || inRange(h.date)))) {
    return true;
  }
  if (ct.attenderStates && typeof ct.attenderStates === 'object' && Object.values(ct.attenderStates).some((s) => s && (inRange(s.lastCalledAt) || inRange(s.updatedAt) || inRange(s.firstCalledAt)))) {
    return true;
  }
  return false;
}

async function exportOctNov() {
  if (!MONGODB_URI) throw new Error('MONGODB_URI is not defined in environment');
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`Connecting to MongoDB (${DB_NAME}) for Oct-Nov 2026...`);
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

    const regs = allRegs.filter(isRegInRange);
    const regContactIds = new Set(
      regs.map((r) => String(r.contactId || r.leadId || r.contact_id || '').trim()).filter(Boolean)
    );
    const contacts = allContacts.filter(
      (ct) => isContactInRange(ct) || regContactIds.has(String(ct._id)) || (ct.id && regContactIds.has(String(ct.id)))
    );

    const collections = { registrations: regs, contacts, attenders, settings, programs };
    const counts = Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, v.length]));

    for (const [colName, docs] of Object.entries(collections)) {
      const filePath = path.join(outDir, `${colName}.json`);
      fs.writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf-8');
      const sizeMB = (fs.statSync(filePath).size / (1024 * 1024)).toFixed(2);
      console.log(`  ✓ Saved oct_nov_2026/${colName}.json (${docs.length} records, ${sizeMB} MB)`);
    }

    const combinedPath = path.join(dumpRoot, 'oct_nov_2026_all_data.json');
    fs.writeFileSync(
      combinedPath,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          database: DB_NAME,
          period: { label: 'October-November 2026', start: START_ISO, end: END_ISO, timezone: 'Asia/Kolkata' },
          counts,
          collections,
        },
        null,
        2
      ),
      'utf-8'
    );
    const combinedSizeMB = (fs.statSync(combinedPath).size / (1024 * 1024)).toFixed(2);
    console.log(`  ✓ Saved oct_nov_2026_all_data.json (${combinedSizeMB} MB)`);
  } finally {
    await client.close();
  }
}

exportOctNov().catch((err) => {
  console.error('Oct-Nov export failed:', err);
  process.exit(1);
});
