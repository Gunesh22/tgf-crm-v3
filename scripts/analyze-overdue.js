// scripts/analyze-overdue.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbDumpDir = path.resolve(__dirname, '../../db_dump');
const contactsFile = path.join(dbDumpDir, 'contacts.json');
const regsFile = path.join(dbDumpDir, 'registrations.json');

const contacts = JSON.parse(fs.readFileSync(contactsFile, 'utf8'));
const regs = JSON.parse(fs.readFileSync(regsFile, 'utf8'));
const regIds = new Set(regs.map(r => r.contactId || r.contact_id).filter(Boolean));

function parseDate(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') {
    if (raw.seconds) return new Date(raw.seconds * 1000);
    if (raw._seconds) return new Date(raw._seconds * 1000);
    if (raw instanceof Date) return raw;
  }
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

function getISTDateStr(raw) {
  const d = parseDate(raw);
  if (!d) return null;
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

const overdueList = [];

contacts.forEach(c => {
  let cbDate = c.callbackDate || c.callback_date;
  let cbStatus = c.callbackStatus || c.callback_status;
  let attender = c.attenderName || 'Unassigned';

  if (!cbDate && c.attenderStates) {
    for (const [aId, st] of Object.entries(c.attenderStates)) {
      if (st && st.callbackDate) {
        cbDate = st.callbackDate;
        cbStatus = st.callbackStatus;
        attender = st.attenderName || aId;
        break;
      }
    }
  }

  if (!cbDate) return;
  const cbDateStr = getISTDateStr(cbDate);
  if (!cbDateStr || cbDateStr < '2026-10-01' || cbDateStr > '2026-11-19') return;

  const cbStatClean = String(cbStatus || 'pending').toLowerCase().trim();
  const isCompleted = cbStatClean === 'done' || cbStatClean === 'completed' || cbStatClean === 'called';
  const isCancelled = cbStatClean === 'cancelled';
  if (isCompleted || isCancelled) return;

  const lastCallDateStr = getISTDateStr(c.lastCalledAt);

  overdueList.push({
    contactId: c._id || c.id,
    name: c.Name || c.name || 'Unnamed',
    phone: c.Phone || c.phone || '',
    city: c.City || c.city || '',
    attenderName: attender,
    callbackDate: cbDateStr,
    callbackTime: c.callbackTime || '',
    callbackStatus: cbStatClean,
    pipelineStage: c.pipelineStage || '',
    status: c.status || '',
    calledFor: c['Called For'] || c.calledFor || '',
    lastCalledAt: lastCallDateStr || '',
    remark: (c.remark || '').replace(/\r?\n/g, ' '),
    periodGroup: cbDateStr <= '2026-10-31' ? 'October 2026' : (cbDateStr === '2026-11-19' ? 'Nov 19 (Due Today)' : 'Nov 01 - Nov 18')
  });
});

overdueList.sort((a, b) => a.callbackDate.localeCompare(b.callbackDate));

const jsonOut = path.join(dbDumpDir, 'overdue_followups_oct_nov_2026.json');
fs.writeFileSync(jsonOut, JSON.stringify(overdueList, null, 2), 'utf8');

const headers = ['contactId', 'name', 'phone', 'city', 'attenderName', 'callbackDate', 'callbackTime', 'callbackStatus', 'pipelineStage', 'status', 'calledFor', 'lastCalledAt', 'remark', 'periodGroup'];
const csvRows = [headers.join(',')];
for (const item of overdueList) {
  const row = headers.map(h => {
    let val = String(item[h] || '').replace(/"/g, '""');
    return `"${val}"`;
  });
  csvRows.push(row.join(','));
}
const csvOut = path.join(dbDumpDir, 'overdue_followups_oct_nov_2026.csv');
fs.writeFileSync(csvOut, csvRows.join('\n'), 'utf8');

console.log(`Generated ${overdueList.length} overdue records.`);
console.log(`JSON: ${jsonOut}`);
console.log(`CSV: ${csvOut}`);
