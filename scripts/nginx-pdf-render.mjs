import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webName = process.env.WEB_NAME || '';
const webPort = process.env.WEB_PORT || '';
if (!webName || !webPort) {
  process.stderr.write('pdf render missing container\n');
  process.exit(1);
}

function minimalPdf() {
  const parts = ['%PDF-1.4\n'];
  const offsets = [0];
  const add = (body) => {
    offsets.push(Buffer.byteLength(parts.join(''), 'utf8'));
    parts.push(body);
  };
  add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  add('2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] /MediaBox [0 0 200 200] >>\nendobj\n');
  add(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>\nendobj\n',
  );
  const stream = 'BT /F1 24 Tf 40 100 Td (OK) Tj ET';
  add(`4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
  const body = parts.join('');
  const startxref = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;
  return Buffer.from(body + xref, 'utf8');
}

const listed = execFileSync(
  'docker',
  ['exec', webName, 'sh', '-c', 'ls /usr/share/nginx/html/assets/*.mjs'],
  { encoding: 'utf8' },
);
const workerPath = listed
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.includes('pdf.worker'));
if (!workerPath) {
  process.stderr.write('pdf worker asset missing\n');
  process.exit(1);
}
const workerUrl = workerPath.slice('/usr/share/nginx/html'.length);

const dir = mkdtempSync(join(tmpdir(), 'pdf-smoke-'));
const pdfB64 = minimalPdf().toString('base64');
const js = `import * as pdfjs from '/pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = ${JSON.stringify(workerUrl)};
const raw = Uint8Array.from(atob(${JSON.stringify(pdfB64)}), (ch) => ch.charCodeAt(0));
const task = pdfjs.getDocument({
  data: raw,
  disableRange: true,
  disableStream: true,
  isEvalSupported: false,
});
const pdf = await task.promise;
const page = await pdf.getPage(1);
const viewport = page.getViewport({ scale: 1 });
const canvas = document.getElementById('c');
canvas.width = Math.ceil(viewport.width);
canvas.height = Math.ceil(viewport.height);
await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
document.body.dataset.ready = String(canvas.width);
`;
writeFileSync(join(dir, 'pdf-smoke.js'), js);
writeFileSync(
  join(dir, 'pdf-smoke.html'),
  '<!DOCTYPE html><html><body><canvas id="c"></canvas><script type="module" src="/pdf-smoke.js"></script></body></html>',
);

function copyIn(src, dest) {
  execFileSync('docker', ['cp', src, `${webName}:${dest}`], { stdio: 'inherit' });
}
copyIn(join(root, 'node_modules/pdfjs-dist/build/pdf.mjs'), '/usr/share/nginx/html/pdf.mjs');
copyIn(join(dir, 'pdf-smoke.js'), '/usr/share/nginx/html/pdf-smoke.js');
copyIn(join(dir, 'pdf-smoke.html'), '/usr/share/nginx/html/pdf-smoke.html');

const origin = `http://127.0.0.1:${webPort}`;
const lib = await fetch(`${origin}/pdf.mjs`);
const libType = (lib.headers.get('content-type') || '').toLowerCase();
if (!lib.ok || !libType.includes('javascript')) {
  process.stderr.write('library mime rejected\n');
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  let failed = false;
  page.on('pageerror', () => {
    failed = true;
  });
  await page.goto(`${origin}/pdf-smoke.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('body[data-ready]', { timeout: 30_000 });
  const ready = await page.locator('body').getAttribute('data-ready');
  const width = Number(ready);
  if (!Number.isFinite(width) || width <= 0 || failed) {
    process.stderr.write('pdf canvas render failed\n');
    process.exit(1);
  }
  process.stdout.write('nginx pdf canvas render ok\n');
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
