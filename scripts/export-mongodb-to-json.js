// scripts/export-mongodb-to-json.js
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = process.env.MONGODB_URI;
const targetDir = path.resolve(__dirname, '../../db_dump');

async function exportAll() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI is not defined in environment');
  }

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  console.log('Connecting to MongoDB...');
  const client = new MongoClient(MONGODB_URI);
  await client.connect();

  try {
    const db = client.db('tgf_crm');
    const collections = await db.listCollections().toArray();

    console.log(`Found ${collections.length} collections in 'tgf_crm'. Exporting to: ${targetDir}\n`);

    const fullDump = {
      exportedAt: new Date().toISOString(),
      database: 'tgf_crm',
      counts: {},
      collections: {}
    };

    for (const col of collections) {
      if (col.type === 'view') continue;
      const colName = col.name;
      console.log(`Fetching documents from '${colName}'...`);
      const docs = await db.collection(colName).find({}).toArray();
      
      const filePath = path.join(targetDir, `${colName}.json`);
      fs.writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf-8');
      
      const stat = fs.statSync(filePath);
      const sizeMB = (stat.size / (1024 * 1024)).toFixed(2);
      
      fullDump.counts[colName] = docs.length;
      fullDump.collections[colName] = docs;

      console.log(`  ✓ Saved ${colName}.json (${docs.length} records, ${sizeMB} MB)`);
    }

    // Write combined single JSON file
    const combinedFilePath = path.join(targetDir, 'tgf_crm_all_data.json');
    console.log(`\nWriting combined JSON file: ${combinedFilePath}...`);
    fs.writeFileSync(combinedFilePath, JSON.stringify(fullDump, null, 2), 'utf-8');
    const combinedStat = fs.statSync(combinedFilePath);
    console.log(`  ✓ Saved tgf_crm_all_data.json (${(combinedStat.size / (1024 * 1024)).toFixed(2)} MB)`);

    console.log('\nAll data successfully exported to JSON!');
  } finally {
    await client.close();
  }
}

exportAll().catch(err => {
  console.error('Export failed:', err);
  process.exit(1);
});
