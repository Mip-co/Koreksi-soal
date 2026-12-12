/* Logika inti (tanpa DOM): penilaian, deteksi struktur sheet, penulisan ke XML .xlsx */
(function (root) {
  'use strict';
  const colNum = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const colLet = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  const asInt = v => typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? +v : null;
  const txt = v => v == null ? '' : String(v).trim();
  const total = c => c.pg.n + c.isian.n + c.essay.n;
  const maks = c => c.pg.n * c.pg.b + c.isian.n * c.isian.b + c.essay.n * c.essay.b;

  // a: {pg:'ABCD..', isian:[bool], essay:[bool]}; key: string; c: pengaturan
  function score(a, key, c) {
    const pts = []; let ok = 0;
    for (let i = 0; i < c.pg.n; i++) { const h = !!key[i] && (a.pg || '')[i] === key[i]; if (h) ok++; pts.push(h ? c.pg.b : c.pg.s); }
    for (const k of ['isian', 'essay']) for (let i = 0; i < c[k].n; i++) pts.push(!a[k] || a[k][i] !== false ? c[k].b : c[k].s);
    const sum = (x, y) => pts.slice(x, y).reduce((p, q) => p + q, 0), p = c.pg.n, q = p + c.isian.n, t = sum(0, pts.length), mx = maks(c);
    return { pts, ok, total: t, pg: sum(0, p), isian: sum(p, q), essay: sum(q, pts.length), final: mx ? t * 100 / mx : 0 };
  }

  // ws: objek sheet dari SheetJS; N: jumlah soal total
  function detect(ws, N) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ws['!ref'] || 'A1:A1');
    const maxCol = colNum(m[3]), maxRow = +m[4];
    const cell = (r, c) => ws[colLet(c) + r], v = (r, c) => { const x = cell(r, c); return x ? x.v : undefined; };
    let hr = 0, qs = [];
    outer: for (let r = 1; r <= Math.min(maxRow, 30); r++)
      for (let s = 1; s <= maxCol - N + 1; s++) {
        let ok = true; for (let k = 0; k < N; k++) if (asInt(v(r, s + k)) !== k + 1) { ok = false; break; }
        if (ok) { hr = r; qs = Array.from({ length: N }, (_, k) => s + k); break outer; }
      }
    if (!hr) throw new Error(`Sheet ini tidak punya header nomor soal 1-${N} berurutan. Cek jumlah soal di Pengaturan atau pilih sheet lain.`);
    const find = (words, min = 1) => { for (let c = min; c <= maxCol; c++) for (let r = Math.max(1, hr - 3); r <= hr + 3; r++) if (words.includes(txt(v(r, c)).toLowerCase())) return c; return null; };
    const notes = [];
    let nc = find(['nama siswa', 'nama', 'nama lengkap']);
    if (!nc) { nc = Math.max(1, qs[0] - 1); notes.push(`Header NAMA SISWA tidak ditemukan; kolom ${colLet(nc)} dipakai.`); }
    const after = qs[N - 1] + 1;
    const jc = find(['jml', 'jumlah'], after); let tc = find(['total', 'nilai', 'nilai akhir'], after);
    if (!tc) { tc = (jc || after - 1) + 1; notes.push(`Header Total/Nilai tidak ditemukan; kolom ${colLet(tc)} dipakai.`); }
    const rows = [];
    for (let r = hr + 1; r <= maxRow; r++) {
      if (!txt(v(r, nc))) { if (rows.length || r > hr + 6) break; continue; }
      rows.push({ row: r, name: txt(v(r, nc)) });
    }
    if (!rows.length) throw new Error(`Tidak ada siswa terdeteksi. Nama siswa seharusnya di kolom ${colLet(nc)} di bawah header.`);
    const cnt = {}; rows.forEach(r => { const k = r.name.toLowerCase(); cnt[k] = (cnt[k] || 0) + 1; });
    rows.forEach(r => { r.label = cnt[r.name.toLowerCase()] > 1 ? `${r.name} (baris ${r.row})` : r.name; });
    if (Object.values(cnt).some(x => x > 1)) notes.push('Ada nama siswa ganda; nomor baris ditambahkan pada nama.');
    const f = c => { const x = cell(rows[0].row, c); return !!(x && x.f); };
    return { hr, nc, qs, jc, tc, rows, totF: f(tc), jmlF: jc ? f(jc) : false, notes };
  }

  // --- penulisan XML (menjaga logo, format, merged cells, rumus) ---
  const unesc = s => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const attr = (t, n) => { const m = new RegExp('\\s' + n + '="([^"]*)"').exec(t); return m ? m[1] : null; };
  const num = x => { if (Number.isInteger(x)) return String(x); const s = String(+x); return s.includes('e') ? (+x).toFixed(10).replace(/0+$/, '').replace(/\.$/, '') : s; };
  const findRow = (xml, n) => new RegExp('<row r="' + n + '"(?=[\\s>/])[^>]*?(?:/>|>[\\s\\S]*?</row>)').exec(xml);

  function patchRow(rowXml, vals) {
    if (/\/>\s*$/.test(rowXml) && !rowXml.includes('</row>')) rowXml = rowXml.replace(/\s*\/>\s*$/, '></row>');
    const rn = /<row r="(\d+)"/.exec(rowXml)[1]; let ins = false;
    for (const [col, val] of Object.entries(vals)) {
      const ref = col + rn, m = new RegExp('<c r="' + ref + '"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)').exec(rowXml);
      if (m) {
        const style = (/\ss="\d+"/.exec(m[1]) || [''])[0];
        const f = /<f\b[^>]*\/>|<f\b[^>]*>[\s\S]*?<\/f>/.exec(m[2] || '');
        const nw = `<c r="${ref}"${style}>${f ? f[0] : ''}<v>${num(val)}</v></c>`;
        rowXml = rowXml.slice(0, m.index) + nw + rowXml.slice(m.index + m[0].length);
      } else {
        const tgt = colNum(col); let pos = rowXml.lastIndexOf('</row>'), cm; const re = new RegExp('<c r="([A-Z]+)' + rn + '"', 'g');
        while ((cm = re.exec(rowXml))) if (colNum(cm[1]) > tgt) { pos = cm.index; break; }
        rowXml = rowXml.slice(0, pos) + `<c r="${ref}"><v>${num(val)}</v></c>` + rowXml.slice(pos); ins = true;
      }
    }
    return ins ? rowXml.replace(/(<row\b[^>]*?)\sspans="[^"]*"/, '$1') : rowXml;
  }

  // results: [{row, pts, total, final}] -> Uint8Array .xlsx baru (file asli tidak diubah)
  async function exportXlsx(JSZip, buf, sheetName, L, results) {
    const zip = await JSZip.loadAsync(buf);
    const wbx = await zip.file('xl/workbook.xml').async('string');
    const tag = (wbx.match(/<sheet\b[^>]*>/g) || []).find(t => unesc(attr(t, 'name') || '') === sheetName);
    if (!tag) throw new Error(`Sheet "${sheetName}" tidak ditemukan di dalam file.`);
    const rid = attr(tag, 'r:id');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const rt = (rels.match(/<Relationship\b[^>]*>/g) || []).find(t => attr(t, 'Id') === rid);
    if (!rt) throw new Error('Struktur file Excel tidak lengkap (relasi sheet tidak ditemukan).');
    const tg = attr(rt, 'Target'), part = tg[0] === '/' ? tg.slice(1) : 'xl/' + tg;
    let xml = await zip.file(part).async('string');
    for (const r of results) {
      const vals = {}; r.pts.forEach((p, i) => { vals[colLet(L.qs[i])] = p; });
      if (L.jc) vals[colLet(L.jc)] = r.total;
      if (L.tc) vals[colLet(L.tc)] = L.totF ? r.final : Math.round(r.final * 100) / 100;
      const m = findRow(xml, r.row);
      if (!m) throw new Error(`Baris ${r.row} tidak ditemukan di XML sheet; file tidak diubah.`);
      xml = xml.slice(0, m.index) + patchRow(m[0], vals) + xml.slice(m.index + m[0].length);
    }
    zip.file(part, xml);
    const cm = /<calcPr\b([^>]*?)\/>/.exec(wbx); let w = wbx;
    if (cm && !cm[1].includes('fullCalcOnLoad')) { const p = cm.index + cm[0].length - 2; w = wbx.slice(0, p) + ' fullCalcOnLoad="1"' + wbx.slice(p); }
    zip.file('xl/workbook.xml', w);
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  const Core = { colLet, total, maks, score, detect, exportXlsx, patchRow };
  if (typeof module !== 'undefined') module.exports = Core; else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
