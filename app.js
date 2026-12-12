(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const LS = 'koreksi-web-v1';
  const PRESET = {
    sas: { pg: { n: 25, b: 2, s: 1 }, isian: { n: 10, b: 4, s: 3 }, essay: { n: 5, b: 6, s: 5 }, opsi: 4 },
    sts: { pg: { n: 10, b: 2, s: 1 }, isian: { n: 5, b: 3, s: 2 }, essay: { n: 5, b: 5, s: 4 }, opsi: 4 }
  };
  let P = { cfg: null, sessions: {}, last: {} };
  try { Object.assign(P, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
  let cfg = P.cfg || JSON.parse(JSON.stringify(PRESET.sas));
  const store = () => { P.cfg = cfg; try { localStorage.setItem(LS, JSON.stringify(P)); } catch (e) {} };
  let wb = null, buf = null, fname = '', sheet = '', lay = null, S = null, cur = 0, W = null, dirty = false, tab = 'file';

  const msg = (t, err) => { $('msg').textContent = t || ''; $('msg').className = err ? 'err' : 'ok'; };
  const L = () => 'ABCDE'.slice(0, cfg.opsi);
  const clean = s => s.replace(/\s+/g, '').toUpperCase();
  const okLetters = (s, n) => s.length === n && [...s].every(c => L().includes(c));
  const keyOK = () => !!S && okLetters(S.key || '', cfg.pg.n);
  const rng = (a, n) => n ? `${a + 1}-${a + n}` : '-';

  // ---------- tab ----------
  function show(t) {
    tab = t;
    for (const s of ['file', 'kunci', 'koreksi', 'set']) $('t-' + s).hidden = s !== t;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'koreksi' && lay) $('pgIn').focus();
  }
  $('tabs').onclick = e => { const b = e.target.closest('button'); if (b) show(b.dataset.t); };

  // ---------- pengaturan ----------
  function renderSet() {
    const rows = [['pg', 'PG'], ['isian', 'Isian'], ['essay', 'Essay']];
    $('setForm').innerHTML = '<table><tr><th></th><th>Jumlah soal</th><th>Poin benar</th><th>Poin salah</th></tr>' +
      rows.map(([k, l]) => `<tr><td>${l}</td>` + ['n', 'b', 's'].map(f => `<td><input type="number" min="0" data-k="${k}" data-f="${f}" value="${cfg[k][f]}"></td>`).join('') + '</tr>').join('') +
      `</table><label>Pilihan jawaban PG: A sampai <select id="opsi" style="flex:none">${[2, 3, 4, 5].map(n => `<option value="${n}"${n === cfg.opsi ? ' selected' : ''}>${'ABCDE'[n - 1]}</option>`).join('')}</select></label>`;
    const p = cfg.pg.n, i = cfg.isian.n;
    $('setInfo').textContent = `Total ${Core.total(cfg)} soal: PG ${rng(0, p)}, Isian ${rng(p, i)}, Essay ${rng(p + i, cfg.essay.n)}. Skor maksimal ${Core.maks(cfg)}. Nilai akhir = total poin / ${Core.maks(cfg)} x 100.`;
  }
  $('setForm').onchange = e => {
    const t = e.target;
    if (t.id === 'opsi') cfg.opsi = +t.value;
    else if (t.dataset.k) cfg[t.dataset.k][t.dataset.f] = Math.max(0, parseInt(t.value, 10) || 0);
    store(); if (wb) analyze(); else renderAll();
  };
  document.querySelector('[data-p]').parentNode.onclick = e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    cfg = JSON.parse(JSON.stringify(PRESET[b.dataset.p])); store(); if (wb) analyze(); else renderAll();
  };

  // ---------- file ----------
  $('fileIn').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { msg('Format tidak didukung. Gunakan file .xlsx.', 1); return; }
    try { buf = await f.arrayBuffer(); wb = XLSX.read(buf, { type: 'array' }); }
    catch (err) { wb = null; msg('File Excel tidak bisa dibuka. File mungkin rusak.', 1); return; }
    fname = f.name; $('fname').textContent = fname;
    const names = wb.SheetNames;
    sheet = names.includes(P.last.sheet) ? P.last.sheet : names[0];
    $('sheetSel').innerHTML = names.map(n => `<option${n === sheet ? ' selected' : ''}>${esc(n)}</option>`).join('');
    analyze();
  };
  $('load').onclick = () => { if (!wb) { msg('Pilih file Excel dulu.', 1); return; } sheet = $('sheetSel').value; analyze(); };

  function analyze() {
    S = null; lay = null;
    try { lay = Core.detect(wb.Sheets[sheet], Core.total(cfg)); }
    catch (e) { msg(e.message, 1); renderAll(); return; }
    const id = fname + '|' + sheet;
    S = P.sessions[id] || (P.sessions[id] = { key: '', ans: {} });
    P.last.sheet = sheet; store(); cur = 0; loadW(); msg(`${lay.rows.length} siswa terdeteksi.`); renderAll();
  }

  function renderFile() {
    const c = Core.colLet;
    $('layout').textContent = lay ? [
      `Kolom nama: ${c(lay.nc)} | soal: ${c(lay.qs[0])}:${c(lay.qs[lay.qs.length - 1])} (header baris ${lay.hr})`,
      `Kolom Jml: ${lay.jc ? c(lay.jc) + (lay.jmlF ? ' (rumus dipertahankan)' : '') : 'tidak ada'} | Nilai/Total: ${c(lay.tc)}${lay.totF ? ' (rumus dipertahankan)' : ''}`,
      `Baris siswa: ${lay.rows[0].row}-${lay.rows[lay.rows.length - 1].row}`, ...lay.notes.map(n => 'Catatan: ' + n)].join('\n') : '';
    $('rekapBox').hidden = !lay; if (!lay) return;
    let done = 0;
    const rows = lay.rows.map((r, i) => {
      const a = S.ans[r.row]; if (a) done++;
      const sc = a && keyOK() ? Core.score(a, S.key, cfg) : null;
      return `<tr data-i="${i}"><td>${i + 1}</td><td>${esc(r.label)}</td><td>${sc ? sc.ok : a ? '✓' : '-'}</td><td>${sc ? sc.total : '-'}</td><td><b>${sc ? sc.final.toFixed(2) : '-'}</b></td></tr>`;
    }).join('');
    $('rekap').innerHTML = '<tr><th>No</th><th>Nama</th><th>PG benar</th><th>Total</th><th>Nilai</th></tr>' + rows;
    $('stat').textContent = `${done} dari ${lay.rows.length} siswa sudah dikoreksi.` + (keyOK() ? '' : ' Simpan kunci jawaban agar nilai muncul.');
  }
  $('rekap').onclick = e => { const t = e.target.closest('tr[data-i]'); if (t) { go(+t.dataset.i, false); show('koreksi'); } };

  // ---------- kunci ----------
  function renderKey() {
    $('kNo').hidden = !!S; $('kBody').hidden = !S; if (!S) return;
    $('kHint').textContent = `Ketik ${cfg.pg.n} huruf (${L()[0]}-${L()[L().length - 1]}), contoh: ${'ABCD'.repeat(7).slice(0, cfg.pg.n)}`;
    if (document.activeElement !== $('kIn')) $('kIn').value = S.key || '';
    $('kIn').maxLength = cfg.pg.n + 10;
    $('kChips').innerHTML = [...(S.key || '')].map((ch, i) => `<span class="chip">${i + 1}<b>${ch}</b></span>`).join('');
  }
  const saveKey = () => {
    const k = clean($('kIn').value);
    if (!okLetters(k, cfg.pg.n)) { msg(`Kunci harus tepat ${cfg.pg.n} huruf, hanya ${L().split('').join(', ')} (sekarang ${k.length}).`, 1); return; }
    S.key = k; store(); msg('Kunci tersimpan. Nilai siswa dihitung ulang otomatis.'); renderAll();
  };
  $('kSave').onclick = saveKey; $('kIn').onkeydown = e => { if (e.key === 'Enter') saveKey(); };

  // ---------- koreksi ----------
  function loadW() {
    const r = lay && lay.rows[cur], a = r && S.ans[r.row];
    const flags = (k, n) => Array.from({ length: n }, (_, i) => !a || !a[k] || a[k][i] !== false);
    W = { pg: a ? a.pg : '', isian: flags('isian', cfg.isian.n), essay: flags('essay', cfg.essay.n) }; dirty = false;
  }
  const btn = (g, i, v) => `<button class="chip ${v ? 'ok' : 'no'}" data-g="${g}" data-i="${i}">${(g === 'isian' ? cfg.pg.n : cfg.pg.n + cfg.isian.n) + i + 1}<b>${v ? 'B' : 'S'}</b></button>`;

  function renderKor() {
    $('korNo').hidden = !!lay; $('korBody').hidden = !lay; if (!lay) return;
    $('stuSel').innerHTML = lay.rows.map((r, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${i + 1}. ${esc(r.label)}${S.ans[r.row] ? ' ✓' : ''}</option>`).join('');
    $('pgBox').hidden = !cfg.pg.n;
    $('pgTitle').textContent = `PG soal ${rng(0, cfg.pg.n)}: ketik ${cfg.pg.n} huruf`;
    $('pgIn').maxLength = cfg.pg.n + 10;
    if (document.activeElement !== $('pgIn')) $('pgIn').value = W.pg;
    $('isBox').hidden = !cfg.isian.n; $('esBox').hidden = !cfg.essay.n;
    $('isTitle').textContent = `Isian soal ${rng(cfg.pg.n, cfg.isian.n)}`; $('esTitle').textContent = `Essay soal ${rng(cfg.pg.n + cfg.isian.n, cfg.essay.n)}`;
    $('isGrid').innerHTML = W.isian.map((v, i) => btn('isian', i, v)).join('');
    $('esGrid').innerHTML = W.essay.map((v, i) => btn('essay', i, v)).join('');
    renderLive();
  }
  function renderLive() {
    const pg = clean($('pgIn').value).slice(0, cfg.pg.n);
    $('pgMarks').innerHTML = Array.from({ length: cfg.pg.n }, (_, i) => {
      const ch = pg[i] || '', st = ch && keyOK() ? (ch === S.key[i] ? 'ok' : 'no') : '';
      return `<span class="chip ${st}">${i + 1}<b>${ch || '·'}</b></span>`;
    }).join('');
    if (!keyOK()) { $('sum').textContent = 'Simpan kunci jawaban dulu di tab Kunci.'; return; }
    const s = Core.score({ pg, isian: W.isian, essay: W.essay }, S.key, cfg);
    $('sum').innerHTML = `<big>${s.final.toFixed(2)}</big><span>nilai akhir</span><span>PG benar ${s.ok}/${cfg.pg.n}</span><span>PG ${s.pg} · Isian ${s.isian} · Essay ${s.essay}</span><span>Total ${s.total}/${Core.maks(cfg)}</span>`;
  }
  $('pgIn').oninput = () => { dirty = true; renderLive(); };
  $('pgIn').onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); const b = document.querySelector('#isGrid .chip, #esGrid .chip'); if (b) b.focus(); else saveStu(); }
  };
  function mark(b, v) {
    W[b.dataset.g][+b.dataset.i] = v; dirty = true;
    b.className = 'chip ' + (v ? 'ok' : 'no'); b.lastChild.textContent = v ? 'B' : 'S'; renderLive();
  }
  for (const id of ['isGrid', 'esGrid']) {
    $(id).onclick = e => { const b = e.target.closest('.chip'); if (b) mark(b, !W[b.dataset.g][+b.dataset.i]); };
  }
  document.addEventListener('keydown', e => {
    const b = document.activeElement;
    if (b && b.dataset && b.dataset.g && /^[bs]$/i.test(e.key) && !e.ctrlKey && !e.altKey) {
      e.preventDefault(); mark(b, e.key.toLowerCase() === 'b');
      const all = [...document.querySelectorAll('#isGrid .chip, #esGrid .chip')], nx = all[all.indexOf(b) + 1];
      if (nx) nx.focus(); else saveStu();
    } else if (tab === 'koreksi' && lay) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveStu(); }
      else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
      else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
    }
  });
  function saveStu(adv = true) {
    const pg = clean($('pgIn').value);
    if (cfg.pg.n && !okLetters(pg, cfg.pg.n)) { msg(`Jawaban PG harus tepat ${cfg.pg.n} huruf (${L().split('').join(', ')}). Sekarang ${pg.length}.`, 1); return false; }
    S.ans[lay.rows[cur].row] = { pg, isian: [...W.isian], essay: [...W.essay] }; dirty = false; store();
    msg(`${lay.rows[cur].name} tersimpan.`);
    if (adv && cur < lay.rows.length - 1) go(cur + 1, true); else renderAll();
    return true;
  }
  function go(i, skip) {
    if (!lay || i < 0 || i >= lay.rows.length) return;
    if (dirty && !skip) {
      if (okLetters(clean($('pgIn').value), cfg.pg.n) || !cfg.pg.n) { if (!saveStu(false)) return; }
      else if (!confirm('Ada perubahan yang belum disimpan dan PG belum lengkap. Buang perubahan?')) return;
    }
    if (document.activeElement) document.activeElement.blur();
    cur = i; loadW(); renderAll(); if (tab === 'koreksi') $('pgIn').focus();
  }
  $('prev').onclick = () => go(cur - 1); $('next').onclick = () => go(cur + 1);
  $('stuSel').onchange = e => go(+e.target.value);
  $('saveStu').onclick = () => saveStu();

  // ---------- export ----------
  $('export').onclick = async () => {
    if (!keyOK()) { msg('Simpan kunci jawaban dulu di tab Kunci.', 1); return; }
    const idx = lay.rows.map((r, i) => i).filter(i => S.ans[lay.rows[i].row]);
    if (!idx.length) { msg('Belum ada siswa yang dikoreksi.', 1); return; }
    if (idx.length < lay.rows.length && !confirm(`${lay.rows.length - idx.length} siswa belum dikoreksi; barisnya dibiarkan seperti file asli. Lanjut unduh?`)) return;
    const results = idx.map(i => { const r = lay.rows[i]; return { row: r.row, ...Core.score(S.ans[r.row], S.key, cfg) }; });
    try {
      const out = await Core.exportXlsx(JSZip, buf, sheet, lay, results);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = 'HASIL_KOREKSI_' + (sheet.trim().replace(/[^A-Za-z0-9]+/g, '_').toUpperCase() || 'SHEET') + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      msg('File hasil diunduh. File asli tidak diubah.');
    } catch (e) { msg(e.message, 1); }
  };

  function renderAll() { renderSet(); renderFile(); renderKey(); renderKor(); }
  renderAll(); show('file');
})();
