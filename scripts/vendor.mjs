// Copie les lecteurs PDF (pdf.js) et Word (jszip) dans ui/vendor pour qu'ils soient inclus dans l'app.
import fs from 'node:fs';
const out = 'ui/vendor', P = 'node_modules/pdfjs-dist';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(`${P}/legacy/build/pdf.min.mjs`, `${out}/pdf.min.js`);
fs.copyFileSync(`${P}/legacy/build/pdf.worker.min.mjs`, `${out}/pdf.worker.min.js`);
fs.cpSync(`${P}/standard_fonts`, `${out}/standard_fonts`, { recursive: true });
fs.cpSync(`${P}/wasm`, `${out}/wasm`, { recursive: true });
fs.copyFileSync('node_modules/jszip/dist/jszip.min.js', `${out}/jszip.min.js`);
console.log('lecteurs copiés dans', out);
