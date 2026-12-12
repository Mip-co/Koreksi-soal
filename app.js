(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const fmt = n => n.toFixed(2).replace('.', ',');
  const LBL = { pg: 'Pilihan Ganda', isian: 'Isian', essay: 'Essay' };
  const PRESET = {
    sas: { order: ['pg', 'isian', 'essay'], opsi: 4, pg: { n: 25, b: 2, hi: 1, lo: 1 }, isian: { n: 10, b: 4, hi: 3, lo: 3 }, essay: { n: 5, b: 6, hi: 4, lo: 3 } },
    sts: { order: ['pg', 'isian', 'essay'], opsi: 4, pg: { n: 10, b: 2, hi: 1, lo: 1 }, isian: { n: 5, b: 3, hi: 2, lo: 2 }, essay: { n: 5, b: 5, hi: 4, lo: 3 } }
  };
  const STEPS = [['file', 'File'], ['poin', 'Poin'], ['kunci', 'Kunci'], ['koreksi', 'Koreksi'], ['hasil', 'Hasil']];

  // ---------- Supabase (REST langsung, tanpa library) ----------
  const CFGX = window.APP_CONFIG || {}, base = (CFGX.SUPABASE_URL || '').replace(/\/+$/, '');
  async function api(path, opt = {}) {
    const k = CFGX.SUPABASE_ANON_KEY || '';
    if (!base || !k || /isi-/i.test(base + k)) throw new Error('config.js belum diisi');
    const h = { apikey: k, 'Content-Type': 'application/json', ...(opt.headers || {}) };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    const r = await fetch(base + '/rest/v1/' + path, { ...opt, headers: h });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160));
    const t = await r.text(); return t ? JSON.parse(t) : null;
  }
  const UP = { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } };
  const toB64 = b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = t => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

  // ---------- state ----------
  let lastKey = '', list = [], cur = null, wb = null, buf = null, lay = null, layErr = '';
  let step = 'file', stuIdx = 0, W = null, dirty = false, failMsg = '', statusTxt = '', saveT = null, delArm = 0, loading = '';
  const cfg = () => cur.data.cfg;
  const L = () => 'ABCDE'.slice(0, cfg().opsi);
  const B = () => { const d = cur.data; d.sheets = d.sheets || {}; return d.sheets[d.sheet] || (d.sheets[d.sheet] = { key: '', ans: {} }); };
  const okLetters = (s, n) => s.length === n && [...s].every(c => L().includes(c));
  const keyFull = () => !!cur && !!wb && okLetters(B().key || '', cfg().pg.n);
  const clean = s => s.toUpperCase().replace(/[\s.]/g, '-').replace(/[^A-E-]/g, '');
  const title = () => cur.data.hasFile ? `${(cur.data.sheet || '').trim()} · ${cur.data.fileName.replace(/\.xlsx$/i, '')}` : 'Ujian baru';
  const dateS = x => new Date(x).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  const rng = (a, n) => n ? (n === 1 ? `${a + 1}` : `${a + 1}–${a + n}`) : '-';
  const secInfo = k => Core.secs(cfg()).find(s => s.k === k);
  const doneCount = () => lay ? lay.rows.filter(r => B().ans[r.row]).length : 0;

  function setStatus(t) { statusTxt = t; if ($('status')) $('status').textContent = t; }
  function fail(e) { console.error(e); failMsg = String((e && e.message) || e); setStatus(''); renderBanner(); }

  function touch() {
    cur.updated_at = new Date().toISOString(); cur.title = title();
    if (cur.data.hasFile) {
      const row = { id: cur.id, title: cur.title, data: cur.data, created_at: cur.created_at, updated_at: cur.updated_at };
      const i = list.findIndex(x => x.id === cur.id); if (i >= 0) list[i] = row; else list.unshift(row);
      setStatus('Menyimpan…'); clearTimeout(saveT); saveT = setTimeout(flush, 700);
    }
    renderSide();
  }
  async function flush() {
    saveT = null;
    if (!cur || !cur.data.hasFile) return;
    try {
      await api('sessions', { ...UP, body: JSON.stringify({ id: cur.id, title: cur.title, data: cur.data, created_at: cur.created_at, updated_at: cur.updated_at }) });
      failMsg = ''; renderBanner(); setStatus('✓ Tersimpan');
    } catch (e) { fail(e); }
  }

  // ---------- sesi ----------
  function newSession() {
    let c = null; try { c = JSON.parse(localStorage.getItem('kv2-cfg') || 'null'); } catch (e) {}
    cur = { id: uid(), title: 'Ujian baru', created_at: new Date().toISOString(), updated_at: '', data: { hasFile: false, cfg: c || clone(PRESET.sas), sheets: {} } };
    wb = buf = lay = null; layErr = ''; step = 'file'; stuIdx = 0; W = null; dirty = false; document.body.classList.remove('drawer'); render();
  }
  async function openSession(id) {
    const row = list.find(x => x.id === id); if (!row) return;
    document.body.classList.remove('drawer');
    cur = clone(row); wb = buf = lay = null; layErr = ''; stuIdx = 0; W = null; dirty = false;
    step = cur.data.hasFile ? (cur.data.step || 'koreksi') : 'file'; loading = 'Membuka riwayat…'; render();
    try {
      const f = await api('files?id=eq.' + encodeURIComponent(id) + '&select=b64');
      if (!f || !f[0]) throw new Error('File Excel untuk riwayat ini tidak ditemukan');
      buf = fromB64(f[0].b64); wb = XLSX.read(buf, { type: 'array' });
      if (!wb.SheetNames.includes(cur.data.sheet)) cur.data.sheet = wb.SheetNames[0];
      failMsg = ''; analyze();
    } catch (e) { fail(e); }
    loading = ''; render();
  }
  function analyze() {
    lay = null; layErr = '';
    if (!Core.total(cfg())) { layErr = 'Jumlah soal masih 0. Isi jumlah soal di langkah Poin.'; return; }
    try { lay = Core.detect(wb.Sheets[cur.data.sheet], Core.total(cfg())); cur.data.nStu = lay.rows.length; }
    catch (e) { layErr = e.message; }
    if (lay && stuIdx >= lay.rows.length) stuIdx = 0;
    if (lay) loadW();
  }
  function loadW() {
    const r = lay.rows[stuIdx], a = B().ans[r.row], c = cfg();
    const arr = k => Array.from({ length: c[k].n }, (_, i) => a && a[k] && typeof a[k][i] === 'number' ? a[k][i] : c[k].b);
    W = { pg: a ? a.pg : '', isian: arr('isian'), essay: arr('essay') }; dirty = false;
  }
  async function onFile(f) {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { failMsg = ''; renderBanner(); alert('Gunakan file Excel berformat .xlsx'); return; }
    try { buf = await f.arrayBuffer(); wb = XLSX.read(buf, { type: 'array' }); } catch (e) { wb = null; alert('File Excel tidak bisa dibuka. File mungkin rusak.'); return; }
    cur.data.fileName = f.name; cur.data.sheet = wb.SheetNames[0]; cur.data.hasFile = true; cur.data.step = 'file';
    setStatus('Menyimpan file…');
    try { await api('files', { ...UP, body: JSON.stringify({ id: cur.id, name: f.name, b64: toB64(buf), updated_at: new Date().toISOString() }) }); }
    catch (e) { cur.data.hasFile = false; fail(e); render(); return; }
    failMsg = ''; analyze(); touch(); render();
  }
  async function loadList() {
    try { list = await api('sessions?select=*&order=updated_at.desc') || []; failMsg = ''; return true; }
    catch (e) { list = []; fail(e); return false; }
  }

  // ---------- tampilan ----------
  function render() { renderSide(); renderTop(); renderBanner(); renderSteps(); renderScreen(); }
  function renderSide() {
    $('side').innerHTML = `<div class="brand">Koreksi Ujian</div><button class="newbtn" data-act="new">＋ Ujian baru</button><div class="hist-t">Riwayat</div>` +
      (list.length ? list.map(r => {
        const b = (r.data.sheets || {})[r.data.sheet], d = b ? Object.keys(b.ans).length : 0;
        return `<button class="hist ${cur && r.id === cur.id ? 'on' : ''}" data-act="open" data-id="${esc(r.id)}"><b>${esc(r.title || 'Ujian')}</b><small>${d}/${r.data.nStu || '?'} dikoreksi · ${dateS(r.updated_at)}</small></button>`;
      }).join('') : '<p class="empty">Belum ada riwayat.</p>');
  }
  function renderTop() { $('top').innerHTML = `<button class="burger" data-act="menu" aria-label="Menu">☰</button><div class="ttl">${esc(cur ? title() : 'Koreksi Ujian')}</div><span id="status">${esc(statusTxt)}</span>`; }
  function renderBanner() {
    $('banner').innerHTML = failMsg ? `<div class="fail"><b>Jika teks ini muncul hubungi aa</b><small>${esc(failMsg)}</small><button class="link" data-act="retry">Coba lagi</button></div>` : '';
  }
  function renderSteps() {
    const done = { file: !!wb, poin: !!lay, kunci: keyFull(), koreksi: doneCount() > 0, hasil: false };
    $('steps').innerHTML = STEPS.map(([k, t], i) => `<button class="st ${step === k ? 'on' : ''} ${done[k] ? 'done' : ''}" data-act="step" data-s="${k}"><i>${done[k] ? '✓' : i + 1}</i>${t}</button>`).join('');
    $('steps').hidden = !cur;
  }
  const next = (s, t, ok = true) => `<button class="big pri" data-act="step" data-s="${s}" ${ok ? '' : 'disabled'}>${t} ›</button>`;
  const needFile = '<p class="mut">Masukkan file Excel dulu di langkah File.</p>' + `<button class="big pri" data-act="step" data-s="file">Ke langkah File</button>`;

  function renderScreen() {
    if (!cur) { $('screen').innerHTML = ''; return; }
    if (loading) { $('screen').innerHTML = `<p class="mut">${loading}</p>`; return; }
    const f = { file: scFile, poin: scPoin, kunci: scKunci, koreksi: scKoreksi, hasil: scHasil }[step];
    $('screen').innerHTML = f();
    if (step === 'poin') infoPoin();
    if (step === 'kunci') liveKey();
    if (step === 'koreksi') live();
    const k = (cur.id) + step + stuIdx; if (k !== lastKey) { lastKey = k; window.scrollTo(0, 0); }
  }

  function scFile() {
    const pick = (t, cls) => `<label class="big ${cls}">${t}<input type="file" id="fileIn" accept=".xlsx"></label>`;
    if (!wb) return `<h2>Masukkan file Excel</h2><p class="mut">Pilih file daftar nilai (.xlsx) dari HP atau laptop.</p>${pick('📂 Pilih file Excel', 'pri')}`;
    return `<h2>File sudah masuk ✓</h2><p class="mut">📄 ${esc(cur.data.fileName)}</p>
      <label class="mut" for="sheetSel">Pilih kelas / sheet yang mau dikoreksi</label>
      <select id="sheetSel">${wb.SheetNames.map(n => `<option value="${esc(n)}"${n === cur.data.sheet ? ' selected' : ''}>${esc(n.trim())}</option>`).join('')}</select>
      ${lay ? `<div class="info">✓ ${lay.rows.length} siswa terdeteksi</div>` : `<div class="info bad">${esc(layErr)}</div>`}
      ${next('poin', 'Lanjut: Atur poin')}${pick('Ganti file', '')}`;
  }

  function scPoin() {
    const c = cfg(), cards = c.order.map((k, i) => {
      const s = c[k], pg = k === 'pg', inp = f => `<input type="number" inputmode="numeric" min="0" data-k="${k}" data-f="${f}" value="${s[f]}">`;
      return `<div class="card"><div class="card-h"><b>${LBL[k]}</b><span class="r" data-range="${k}"></span><span class="mv"><button data-act="mv" data-k="${k}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Naik">↑</button><button data-act="mv" data-k="${k}" data-d="1" ${i === 2 ? 'disabled' : ''} aria-label="Turun">↓</button></span></div>
        <div class="fields"><label>Jumlah soal${inp('n')}</label><label>Poin benar${inp('b')}</label>
        ${pg ? `<label>Poin salah${inp('hi')}</label>` : `<label class="wide">Poin salah (boleh rentang, dari … sampai …)<span class="pair">${inp('hi')} sampai ${inp('lo')}</span></label>`}</div></div>`;
    }).join('');
    return `<h2>Atur poin</h2><p class="mut">Urutan kartu = urutan di lembar soal. Pindahkan dengan tombol ↑ ↓.</p>
      <div class="quick">Isi cepat: <button data-act="preset" data-p="sas">SAS 25·10·5</button><button data-act="preset" data-p="sts">STS 10·5·5</button></div>${cards}
      <div class="card"><label class="mut" for="opsi">Pilihan jawaban Pilihan Ganda</label><select id="opsi">${[2, 3, 4, 5].map(n => `<option value="${n}"${n === c.opsi ? ' selected' : ''}>A sampai ${'ABCDE'[n - 1]}</option>`).join('')}</select></div>
      <div id="poinInfo"></div>${next('kunci', 'Lanjut: Kunci jawaban', !!lay)}`;
  }
  function infoPoin() {
    const c = cfg();
    Core.secs(c).forEach(s => { const e = document.querySelector(`[data-range="${s.k}"]`); if (e) e.textContent = 'Soal ' + rng(s.start, s.n); });
    const e = $('poinInfo'); if (!e) return;
    const ex = Object.entries({ essay: c.essay, isian: c.isian }).filter(([, s]) => s.n && s.hi > s.lo).map(([k, s]) => `${LBL[k]}: nilai bisa ${Core.opts(s).join(' / ')}`);
    e.innerHTML = `<div class="info ${wb && !lay ? 'bad' : ''}">Total ${Core.total(c)} soal · skor maksimal ${Core.maks(c)} · nilai akhir = total poin ÷ ${Core.maks(c)} × 100` +
      (ex.length ? '<br>' + ex.join('<br>') : '') + (wb ? (lay ? `<br>✓ ${lay.rows.length} siswa cocok dengan file` : '<br>' + esc(layErr)) : '') + '</div>';
    const b = document.querySelector('#screen .big.pri'); if (b) b.disabled = !lay;
  }

  function scKunci() {
    if (!wb) return needFile;
    const c = cfg(), s = secInfo('pg'), k = B().key || '';
    if (!c.pg.n) return `<h2>Kunci jawaban</h2><p class="mut">Tidak ada soal Pilihan Ganda.</p>${next('koreksi', 'Lanjut: Mulai koreksi')}`;
    return `<h2>Kunci jawaban</h2><p class="mut">Ketik ${c.pg.n} huruf kunci Pilihan Ganda (soal ${rng(s.start, s.n)}). Atau ketuk kotak untuk mengganti huruf.</p>
      <input type="text" id="kIn" class="txt" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${'ABCD'.repeat(7).slice(0, c.pg.n)}" value="${esc(k.replace(/-+$/, ''))}">
      <div id="kChips" class="chips"></div><div id="kInfo" class="info"></div>${next('koreksi', 'Lanjut: Mulai koreksi', true)}`;
  }
  function liveKey() {
    const c = cfg(), s = secInfo('pg'), k = (B().key || '').padEnd(c.pg.n, '-');
    if (!$('kChips')) return;
    $('kChips').innerHTML = [...k].map((ch, i) => `<button class="chip" data-act="kchip" data-i="${i}"><small>${s.start + i + 1}</small><b>${ch === '-' ? '·' : ch}</b></button>`).join('');
    $('kInfo').className = 'info' + (keyFull() ? '' : ' bad'); $('kInfo').textContent = keyFull() ? '✓ Kunci lengkap' : `Terisi ${(k.match(/[A-E]/g) || []).length} dari ${c.pg.n}`;
    const b = document.querySelector('#screen .big.pri'); if (b) b.disabled = !keyFull();
  }

  function scKoreksi() {
    if (!wb) return needFile;
    if (!lay) return `<p class="mut">Atur poin dulu supaya jumlah soal cocok dengan file.</p><button class="big pri" data-act="step" data-s="poin">Ke langkah Poin</button>`;
    if (!keyFull() && cfg().pg.n) return `<p class="mut">Isi kunci jawaban dulu.</p><button class="big pri" data-act="step" data-s="kunci">Ke langkah Kunci</button>`;
    const c = cfg(), r = lay.rows[stuIdx];
    const sec = s => {
      const t = `<h3>${LBL[s.k]} · soal ${rng(s.start, s.n)}</h3>`;
      if (!s.n) return '';
      if (s.k === 'pg') return t + `<input type="text" id="pgIn" class="txt" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ketik ${s.n} huruf jawaban siswa" value="${esc(W.pg.replace(/-+$/, ''))}"><div id="pgMarks" class="chips"></div>`;
      const o = Core.opts(c[s.k]);
      return t + `<p class="mut">Ketuk kotak untuk ganti nilai: ${o.join(' → ')}</p><div class="cells">` + W[s.k].map((v, i) => `<button class="cell ${v === c[s.k].b ? '' : 'x'}" data-act="cell" data-k="${s.k}" data-i="${i}"><small>${s.start + i + 1}</small><b>${v}</b></button>`).join('') + '</div>';
    };
    return `<div class="stu-nav"><button data-act="prev" aria-label="Sebelumnya">‹</button><div class="stu"><small>Siswa ${stuIdx + 1} dari ${lay.rows.length}${B().ans[r.row] ? ' · sudah dikoreksi ✓' : ''}</small><b>${esc(r.name)}</b></div><button data-act="next" aria-label="Berikutnya">›</button></div>
      <select id="stuSel" aria-label="Pilih siswa lain">${lay.rows.map((x, i) => `<option value="${i}"${i === stuIdx ? ' selected' : ''}>${i + 1}. ${esc(x.label)}${B().ans[x.row] ? ' ✓' : ''}</option>`).join('')}</select>
      ${Core.secs(c).map(sec).join('')}
      <div class="bar"><div class="tot" id="totBar"></div><button class="big pri" data-act="save">Simpan &amp; siswa berikutnya ›</button></div>`;
  }
  function live() {
    if (step !== 'koreksi' || !$('totBar')) return;
    const c = cfg(), s = secInfo('pg'), key = B().key || '', pg = W.pg;
    if ($('pgMarks')) $('pgMarks').innerHTML = Array.from({ length: c.pg.n }, (_, i) => {
      const ch = pg[i] && pg[i] !== '-' ? pg[i] : '', st = ch ? (ch === key[i] ? 'ok' : 'no') : '';
      return `<span class="chip ${st}"><small>${s.start + i + 1}</small><b>${ch || '·'}</b></span>`;
    }).join('');
    const r = Core.score({ pg, isian: W.isian, essay: W.essay }, key, c);
    $('totBar').innerHTML = `<big>${fmt(r.final)}</big><span>nilai</span><span class="mut">poin ${r.total} dari ${Core.maks(c)}${c.pg.n ? ` · PG benar ${r.ok}/${c.pg.n}` : ''}</span>`;
  }

  function scHasil() {
    if (!wb) return needFile;
    if (!lay) return `<p class="mut">Atur poin dulu supaya jumlah soal cocok dengan file.</p><button class="big pri" data-act="step" data-s="poin">Ke langkah Poin</button>`;
    const c = cfg(), key = B().key || '', ok = keyFull() || !c.pg.n;
    const rows = lay.rows.map((r, i) => {
      const a = B().ans[r.row], sc = a && ok ? Core.score(a, key, c) : null;
      return `<tr data-act="row" data-i="${i}"><td>${i + 1}</td><td>${esc(r.label)}</td><td>${a ? sc ? sc.total : '✓' : '-'}</td><td><b>${sc ? fmt(sc.final) : '-'}</b></td></tr>`;
    }).join('');
    return `<h2>Hasil</h2><p class="mut">${doneCount()} dari ${lay.rows.length} siswa sudah dikoreksi. Ketuk nama untuk memperbaiki.</p>
      <div class="scroll"><table><tr><th>No</th><th>Nama</th><th>Poin</th><th>Nilai</th></tr>${rows}</table></div>
      <button class="big pri" data-act="export">📥 Unduh Excel hasil koreksi</button>
      <button class="link danger" data-act="del">${delArm ? 'Yakin hapus? Ketuk lagi' : 'Hapus riwayat ini'}</button>`;
  }

  // ---------- aksi ----------
  function go(i, skip) {
    if (!lay || i < 0 || i >= lay.rows.length) return;
    if (dirty && !skip) {
      if (!cfg().pg.n || okLetters(clean($('pgIn').value), cfg().pg.n)) { if (!saveStu(false)) return; }
      else if (!confirm('Jawaban PG belum lengkap. Buang perubahan siswa ini?')) return;
    }
    if (document.activeElement) document.activeElement.blur();
    stuIdx = i; loadW(); renderScreen(); renderSteps();
  }
  function saveStu(adv = true) {
    const c = cfg(), pg = $('pgIn') ? clean($('pgIn').value) : '';
    if (c.pg.n && !okLetters(pg, c.pg.n)) { alert(`Jawaban PG harus tepat ${c.pg.n} huruf (${L().split('').join(', ')}). Sekarang ${pg.length} huruf.`); return false; }
    B().ans[lay.rows[stuIdx].row] = { pg, isian: [...W.isian], essay: [...W.essay] }; dirty = false; touch();
    if (!adv) return true;
    if (stuIdx < lay.rows.length - 1) go(stuIdx + 1, true); else { step = 'hasil'; cur.data.step = step; render(); }
    return true;
  }
  function setStep(s) {
    if (s !== 'file' && !wb) { s = 'file'; }
    if (step === 'koreksi' && dirty && s !== 'koreksi' && lay && (!cfg().pg.n || okLetters(clean($('pgIn') ? $('pgIn').value : ''), cfg().pg.n))) saveStu(false);
    step = s; delArm = 0; if (cur.data.hasFile) { cur.data.step = s; touch(); } render();
  }
  async function doExport() {
    const c = cfg(), key = B().key || '';
    if (c.pg.n && !keyFull()) { alert('Kunci jawaban belum lengkap.'); return; }
    const idx = lay.rows.map((r, i) => i).filter(i => B().ans[lay.rows[i].row]);
    if (!idx.length) { alert('Belum ada siswa yang dikoreksi.'); return; }
    if (idx.length < lay.rows.length && !confirm(`${lay.rows.length - idx.length} siswa belum dikoreksi; barisnya dibiarkan seperti file asli. Lanjut unduh?`)) return;
    try {
      const out = await Core.exportXlsx(JSZip, buf, cur.data.sheet, lay, idx.map(i => { const r = lay.rows[i]; return { row: r.row, ...Core.score(B().ans[r.row], key, c) }; }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = 'HASIL_KOREKSI_' + (cur.data.sheet.trim().replace(/[^A-Za-z0-9]+/g, '_').toUpperCase() || 'SHEET') + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setStatus('✓ File diunduh');
    } catch (e) { alert(e.message); }
  }
  async function doDelete() {
    if (!delArm) { delArm = setTimeout(() => { delArm = 0; if (step === 'hasil') renderScreen(); }, 3500); renderScreen(); return; }
    clearTimeout(delArm); delArm = 0;
    try { await api('sessions?id=eq.' + encodeURIComponent(cur.id), { method: 'DELETE' }); await api('files?id=eq.' + encodeURIComponent(cur.id), { method: 'DELETE' }); }
    catch (e) { fail(e); return; }
    list = list.filter(x => x.id !== cur.id); list.length ? openSession(list[0].id) : newSession();
  }
  function cfgChanged() { try { localStorage.setItem('kv2-cfg', JSON.stringify(cfg())); } catch (e) {} if (wb) analyze(); touch(); }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act, d = el.dataset, c = cur && cfg();
    if (a === 'menu') document.body.classList.toggle('drawer');
    else if (a === 'new') newSession();
    else if (a === 'open') openSession(d.id);
    else if (a === 'retry') { failMsg = ''; init(); }
    else if (a === 'step') setStep(d.s);
    else if (a === 'preset') { cur.data.cfg = clone(PRESET[d.p]); cfgChanged(); renderScreen(); }
    else if (a === 'mv') { const o = c.order, i = o.indexOf(d.k), j = i + +d.d; if (j >= 0 && j < 3) { [o[i], o[j]] = [o[j], o[i]]; cfgChanged(); renderScreen(); } }
    else if (a === 'kchip') { const k = (B().key || '').padEnd(c.pg.n, '-').split(''), cy = ['-', ...L().split('')]; k[+d.i] = cy[(cy.indexOf(k[+d.i]) + 1) % cy.length]; B().key = k.join(''); $('kIn').value = B().key.replace(/-+$/, ''); touch(); liveKey(); renderSteps(); }
    else if (a === 'cell') { const o = Core.opts(c[d.k]), v = W[d.k]; v[+d.i] = o[(o.indexOf(v[+d.i]) + 1) % o.length]; dirty = true; el.querySelector('b').textContent = v[+d.i]; el.classList.toggle('x', v[+d.i] !== c[d.k].b); live(); }
    else if (a === 'prev') go(stuIdx - 1);
    else if (a === 'next') go(stuIdx + 1);
    else if (a === 'save') saveStu();
    else if (a === 'row') { stuIdx = +d.i; loadW(); setStep('koreksi'); }
    else if (a === 'export') doExport();
    else if (a === 'del') doDelete();
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'pgIn') { W.pg = clean(t.value).slice(0, cfg().pg.n); dirty = true; live(); }
    else if (t.id === 'kIn') { B().key = clean(t.value).slice(0, cfg().pg.n); touch(); liveKey(); renderSteps(); }
    else if (t.dataset && t.dataset.k) {
      const s = cfg()[t.dataset.k], f = t.dataset.f, v = Math.max(0, parseInt(t.value, 10) || 0), q = x => document.querySelector(`[data-k="${t.dataset.k}"][data-f="${x}"]`);
      s[f] = v;
      if (t.dataset.k === 'pg' && f === 'hi') s.lo = v;
      if (t.dataset.k !== 'pg' && f === 'hi' && s.lo > v) { s.lo = v; q('lo').value = v; }
      if (t.dataset.k !== 'pg' && f === 'lo' && v > s.hi) { s.hi = v; q('hi').value = v; }
      cfgChanged(); infoPoin(); renderSteps();
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'fileIn') onFile(t.files[0]);
    else if (t.id === 'sheetSel') { cur.data.sheet = t.value; stuIdx = 0; analyze(); touch(); renderScreen(); renderTop(); renderSteps(); }
    else if (t.id === 'opsi') { cfg().opsi = +t.value; cfgChanged(); renderSteps(); }
    else if (t.id === 'stuSel') go(+t.value);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'pgIn') { e.preventDefault(); saveStu(); }
    if (step === 'koreksi' && lay && e.altKey && e.key === 'ArrowLeft') go(stuIdx - 1);
    if (step === 'koreksi' && lay && e.altKey && e.key === 'ArrowRight') go(stuIdx + 1);
  });
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !cur || saveT) return;
    try { const l = await api('sessions?select=*&order=updated_at.desc'); if (l) { list = l; renderSide(); } } catch (e) {}
  });

  async function init() {
    newSession(); const ok = await loadList();
    if (ok && list.length) await openSession(list[0].id); else render();
  }
  init();
})();
