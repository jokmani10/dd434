import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const filePath = path.join(__dirname, '../tmp-100mb.txt');
const outPath = path.join(__dirname, '../tmp-100mb-out.zip');

const stats = fs.statSync(filePath);
console.log('Uploading', filePath, `${(stats.size/(1024*1024)).toFixed(2)} MB`);

const stream = fs.createReadStream(filePath);
const form = new FormData();
form.append('files', stream, { filename: 'tmp-100mb.txt' });

const start = Date.now();
const res = await fetch('http://localhost:3000/api/sort', { method: 'POST', body: form });
const duration = (Date.now() - start) / 1000;
console.log('Status:', res.status, res.statusText);
const buffer = await res.arrayBuffer();
fs.writeFileSync(outPath, Buffer.from(buffer));
console.log('Wrote', outPath, Buffer.byteLength(Buffer.from(buffer)), 'bytes');
console.log('Elapsed (s):', duration.toFixed(3));
