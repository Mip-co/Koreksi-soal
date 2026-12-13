(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const fmt = n => n.toFixed(2).replace('.', ',');
  const LBL = { pg: 'Pilihan Ganda', isian: 'Isian', essay: 'Essay' };
  const TI = { pg: '🔠', isian: '✏️', essay: '📝' };
  const head = (ic, t, sub) => `<div class="hd"><span class="ic">${ic}</span><div><h2>${t}</h2><p class="sub">${sub}</p></div></div>`;
  const NEWB = { pg: { n: 10, b: 2, hi: 1, lo: 1 }, isian: { n: 5, b: 3, hi: 2, lo: 2 }, essay: { n: 5, b: 5, hi: 4, lo: 3 } };
  const blk = (t, o = {}) => ({ id: t, t, ...NEWB[t], ...o });
  const PRESET = {
    sas: { opsi: 4, blocks: [blk('pg', { n: 25, b: 2, hi: 1, lo: 1 }), blk('isian', { n: 10, b: 4, hi: 3, lo: 3 }), blk('essay', { n: 5, b: 6, hi: 4, lo: 3 })] },
    sts: { opsi: 4, blocks: [blk('pg'), blk('isian'), blk('essay')] }
  };
  const STEPS = [['file', 'File'], ['poin', 'Poin'], ['kunci', 'Kunci'], ['koreksi', 'Koreksi'], ['hasil', 'Hasil']];

  // data lama (urutan tetap PG/Isian/Essay) diubah ke daftar bagian; id bagian = nama lama sehingga jawaban lama tetap cocok
  function migCfg(c) {
    if (c.blocks) return c;
    return { opsi: c.opsi || 4, blocks: (c.order || ['pg', 'isian', 'essay']).map(t => ({ id: t, t, ...c[t] })) };
  }
  function migBucket(b) { if (!b.keys) { b.keys = b.key ? { pg: b.key } : {}; delete b.key; } return b; }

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
  const B = () => { const d = cur.data; d.sheets = d.sheets || {}; return migBucket(d.sheets[d.sheet] || (d.sheets[d.sheet] = { keys: {}, ans: {} })); };
  const pgs = () => cfg().blocks.filter(b => b.t === 'pg' && b.n > 0);
  const okLetters = (s, n) => (s || '').length === n && [...s].every(c => L().includes(c));
  const keyFull = () => !!cur && !!wb && pgs().every(b => okLetters(B().keys[b.id], b.n));
  const pgReady = () => pgs().every(b => okLetters(W[b.id], b.n));
  const clean = s => s.toUpperCase().replace(/[\s.]/g, '-').replace(/[^A-E-]/g, '');
  const title = () => cur.data.hasFile ? `${(cur.data.sheet || '').trim()} · ${cur.data.fileName.replace(/\.xlsx$/i, '')}` : 'Ujian baru';
  const dateS = x => new Date(x).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  const rng = (a, n) => n ? (n === 1 ? `${a + 1}` : `${a + 1}–${a + n}`) : '-';
  const lab = b => { const same = cfg().blocks.filter(x => x.t === b.t); return LBL[b.t] + (same.length > 1 ? ' ' + (same.findIndex(x => x.id === b.id) + 1) : ''); };
  const doneCount = () => lay ? lay.rows.filter(r => B().ans[r.row]).length : 0;

  const stCls = () => statusTxt.startsWith('✓') ? 'ok' : statusTxt ? 'wait' : '';
  function setStatus(t) { statusTxt = t; const e = $('status'); if (e) { e.textContent = t; e.className = stCls(); } }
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
    cur = { id: uid(), title: 'Ujian baru', created_at: new Date().toISOString(), updated_at: '', data: { hasFile: false, cfg: c ? migCfg(c) : clone(PRESET.sas), sheets: {} } };
    wb = buf = lay = null; layErr = ''; step = 'file'; stuIdx = 0; W = null; dirty = false; document.body.classList.remove('drawer'); render();
  }
  async function openSession(id) {
    const row = list.find(x => x.id === id); if (!row) return;
    document.body.classList.remove('drawer');
    cur = clone(row); cur.data.cfg = migCfg(cur.data.cfg); wb = buf = lay = null; layErr = ''; stuIdx = 0; W = null; dirty = false;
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
    const r = lay.rows[stuIdx], a = B().ans[r.row] || {}; W = {};
    for (const b of cfg().blocks) W[b.id] = b.t === 'pg' ? (typeof a[b.id] === 'string' ? a[b.id] : '') : Array.from({ length: b.n }, (_, i) => Array.isArray(a[b.id]) && typeof a[b.id][i] === 'number' ? a[b.id][i] : b.b);
    dirty = false;
  }
  async function onFile(f) {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { alert('Gunakan file Excel berformat .xlsx'); return; }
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
    $('side').innerHTML = `<div class="brand"><span class="logo">✓</span>Koreksi Ujian</div><button class="newbtn" data-act="new">＋ Ujian baru</button><div class="hist-t">Riwayat</div>` +
      (list.length ? list.map(r => {
        const b = (r.data.sheets || {})[r.data.sheet], d = b ? Object.keys(b.ans).length : 0;
        return `<button class="hist ${cur && r.id === cur.id ? 'on' : ''}" data-act="open" data-id="${esc(r.id)}"><b>${esc(r.title || 'Ujian')}</b><small>${d}/${r.data.nStu || '?'} dikoreksi · ${dateS(r.updated_at)}</small><i class="hp"><u style="width:${r.data.nStu ? Math.min(100, Math.round(d * 100 / r.data.nStu)) : 0}%"></u></i></button>`;
      }).join('') : '<p class="empty">Belum ada riwayat.</p>');
  }
  function renderTop() { $('top').innerHTML = `<button class="burger" data-act="menu" aria-label="Menu">☰</button><div class="ttl">${esc(cur ? title() : 'Koreksi Ujian')}</div><span id="status" class="${stCls()}">${esc(statusTxt)}</span>`; }
  function renderBanner() {
    $('banner').innerHTML = failMsg ? `<div class="fail"><b>Jika teks ini muncul hubungi aa</b><small>${esc(failMsg)}</small><button class="link" data-act="retry">Coba lagi</button></div>` : '';
  }
  function renderSteps() {
    const done = { file: !!wb, poin: !!lay, kunci: keyFull(), koreksi: doneCount() > 0, hasil: false };
    $('steps').innerHTML = STEPS.map(([k, t], i) => `<button class="st ${step === k ? 'on' : ''} ${done[k] ? 'done' : ''}" data-act="step" data-s="${k}"><i>${done[k] ? '✓' : i + 1}</i>${t}</button>`).join('');
    $('steps').hidden = !cur;
  }
  const next = (s, t, ok = true) => `<button class="big pri" data-act="step" data-s="${s}" ${ok ? '' : 'disabled'}>${t} ›</button>`;
  const needFile = '<p class="mut">Masukkan file Excel dulu di langkah File.</p><button class="big pri" data-act="step" data-s="file">Ke langkah File</button>';
  const needPoin = '<p class="mut">Atur poin dulu supaya jumlah soal cocok dengan file.</p><button class="big pri" data-act="step" data-s="poin">Ke langkah Poin</button>';

  function renderScreen() {
    if (!cur) { $('screen').innerHTML = ''; return; }
    if (loading) { $('screen').innerHTML = `<p class="mut">${loading}</p>`; return; }
    $('screen').innerHTML = { file: scFile, poin: scPoin, kunci: scKunci, koreksi: scKoreksi, hasil: scHasil }[step]();
    if (step === 'poin') infoPoin();
    if (step === 'kunci') liveKey();
    if (step === 'koreksi') live();
    const k = cur.id + step + stuIdx; if (k !== lastKey) { lastKey = k; window.scrollTo(0, 0); }
  }

  function scFile() {
    const pick = (t, cls) => `<label class="big ${cls}">${t}<input type="file" id="fileIn" accept=".xlsx"></label>`;
    if (!wb) return head('📂', 'Masukkan file Excel', 'Langkah 1 dari 5') + `<label class="drop"><span class="dic">📄</span><b>Ketuk di sini untuk memilih file</b><small>File daftar nilai berformat .xlsx dari HP atau laptop</small><input type="file" id="fileIn" accept=".xlsx"></label>`;
    return head('✅', 'File sudah masuk', 'Langkah 1 dari 5') + `<div class="filecard"><span>📄</span><b>${esc(cur.data.fileName)}</b></div>
      <label class="lbl" for="sheetSel">Pilih kelas / sheet yang mau dikoreksi</label>
      <select id="sheetSel">${wb.SheetNames.map(n => `<option value="${esc(n)}"${n === cur.data.sheet ? ' selected' : ''}>${esc(n.trim())}</option>`).join('')}</select>
      ${lay ? `<div class="info">✓ ${lay.rows.length} siswa terdeteksi</div>` : `<div class="info bad">${esc(layErr)}</div>`}
      ${next('poin', 'Lanjut: Atur poin')}${pick('Ganti file', '')}`;
  }

  function scPoin() {
    const c = cfg(), n = c.blocks.length, cards = c.blocks.map((s, i) => {
      const pg = s.t === 'pg', inp = f => `<input type="number" inputmode="numeric" min="0" data-k="${s.id}" data-f="${f}" value="${s[f]}">`;
      return `<div class="card t-${s.t}"><div class="card-h"><span class="tb">${TI[s.t]}</span><b>${lab(s)}</b><span class="r" data-range="${s.id}"></span><span class="mv"><button data-act="mv" data-k="${s.id}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Naik">↑</button><button data-act="mv" data-k="${s.id}" data-d="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Turun">↓</button><button data-act="rm" data-k="${s.id}" ${n === 1 ? 'disabled' : ''} aria-label="Hapus bagian">✕</button></span></div>
        <div class="fields"><label>Jumlah soal${inp('n')}</label><label>Poin benar${inp('b')}</label>
        ${pg ? `<label>Poin salah${inp('hi')}</label>` : `<label class="wide">Poin salah (boleh rentang, dari … sampai …)<span class="pair">${inp('hi')} sampai ${inp('lo')}</span></label>`}</div></div>`;
    }).join('');
    return head('⚙️', 'Atur poin', 'Langkah 2 dari 5') + `<p class="mut">Urutan kartu = urutan di lembar soal. Pindahkan dengan ↑ ↓. Bagian boleh diulang, misalnya Isian, PG, Isian, Essay.</p>
      <div class="quick">Isi cepat: <button data-act="preset" data-p="sas">SAS 25·10·5</button><button data-act="preset" data-p="sts">STS 10·5·5</button></div>${cards}
      <div class="quick">Tambah bagian: <button data-act="add" data-t="pg">＋ Pilihan Ganda</button><button data-act="add" data-t="isian">＋ Isian</button><button data-act="add" data-t="essay">＋ Essay</button></div>
      <div class="card"><label class="mut" for="opsi">Pilihan jawaban Pilihan Ganda</label><select id="opsi">${[2, 3, 4, 5].map(k => `<option value="${k}"${k === c.opsi ? ' selected' : ''}>A sampai ${'ABCDE'[k - 1]}</option>`).join('')}</select></div>
      <div id="poinInfo"></div>${next('kunci', 'Lanjut: Kunci jawaban', !!lay)}`;
  }
  function infoPoin() {
    const c = cfg();
    Core.secs(c).forEach(s => { const e = document.querySelector(`[data-range="${s.id}"]`); if (e) e.textContent = 'Soal ' + rng(s.start, s.n); });
    const e = $('poinInfo'); if (!e) return;
    const ex = c.blocks.filter(s => s.t !== 'pg' && s.n && s.hi > s.lo).map(s => `${lab(s)}: nilai bisa ${Core.opts(s).join(' / ')}`);
    e.innerHTML = `<div class="info ${wb && !lay ? 'bad' : ''}">Total ${Core.total(c)} soal · skor maksimal ${Core.maks(c)} · nilai akhir = total poin ÷ ${Core.maks(c)} × 100` +
      (ex.length ? '<br>' + ex.join('<br>') : '') + (wb ? (lay ? `<br>✓ ${lay.rows.length} siswa cocok dengan file` : '<br>' + esc(layErr)) : '') + '</div>';
    const b = document.querySelector('#screen .big.pri'); if (b) b.disabled = !lay;
  }

  function scKunci() {
    if (!wb) return needFile;
    const ps = Core.secs(cfg()).filter(s => s.t === 'pg' && s.n > 0);
    if (!ps.length) return head('🔑', 'Kunci jawaban', 'Langkah 3 dari 5') + `<p class="mut">Tidak ada soal Pilihan Ganda.</p>${next('koreksi', 'Lanjut: Mulai koreksi')}`;
    return head('🔑', 'Kunci jawaban', 'Langkah 3 dari 5') + `<p class="mut">Ketik huruf kunci tiap bagian Pilihan Ganda. Atau ketuk kotak untuk mengganti huruf.</p>` + ps.map(s =>
      `<h3>${lab(s)} · soal ${rng(s.start, s.n)}</h3><input type="text" class="txt" data-kin="${s.id}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${'ABCD'.repeat(8).slice(0, s.n)}" value="${esc((B().keys[s.id] || '').replace(/-+$/, ''))}"><div class="chips" data-kc="${s.id}"></div>`).join('') +
      `<div id="kInfo" class="info"></div>${next('koreksi', 'Lanjut: Mulai koreksi', true)}`;
  }
  function liveKey() {
    if (!$('kInfo')) return;
    const secs = Core.secs(cfg()).filter(s => s.t === 'pg' && s.n > 0);
    secs.forEach(s => {
      const k = (B().keys[s.id] || '').padEnd(s.n, '-'), e = document.querySelector(`[data-kc="${s.id}"]`);
      if (e) e.innerHTML = [...k].map((ch, i) => `<button class="chip" data-act="kchip" data-k="${s.id}" data-i="${i}"><small>${s.start + i + 1}</small><b>${ch === '-' ? '·' : ch}</b></button>`).join('');
    });
    const have = secs.reduce((t, s) => t + ((B().keys[s.id] || '').match(/[A-E]/g) || []).length, 0), all = secs.reduce((t, s) => t + s.n, 0);
    $('kInfo').className = 'info' + (keyFull() ? '' : ' bad'); $('kInfo').textContent = keyFull() ? '✓ Kunci lengkap' : `Terisi ${have} dari ${all}`;
    const b = document.querySelector('#screen .big.pri'); if (b) b.disabled = !keyFull();
  }

  function scKoreksi() {
    if (!wb) return needFile;
    if (!lay) return needPoin;
    if (!keyFull()) return `<p class="mut">Isi kunci jawaban dulu.</p><button class="big pri" data-act="step" data-s="kunci">Ke langkah Kunci</button>`;
    const c = cfg(), r = lay.rows[stuIdx];
    const sec = s => {
      if (!s.n) return '';
      const t = `<h3>${lab(s)} · soal ${rng(s.start, s.n)}</h3>`;
      if (s.t === 'pg') return t + `<input type="text" class="txt" data-pgin="${s.id}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ketik ${s.n} huruf jawaban siswa" value="${esc(W[s.id].replace(/-+$/, ''))}"><div class="chips" data-pm="${s.id}"></div>`;
      return t + `<p class="mut">Ketuk kotak untuk ganti nilai: ${Core.opts(s).join(' → ')}</p><div class="cells">` + W[s.id].map((v, i) => `<button class="cell ${v === s.b ? '' : 'x'}" data-act="cell" data-k="${s.id}" data-i="${i}"><small>${s.start + i + 1}</small><b>${v}</b></button>`).join('') + '</div>';
    };
    return `<div class="stu-nav"><button data-act="prev" aria-label="Sebelumnya">‹</button><div class="stu"><small>Siswa ${stuIdx + 1} dari ${lay.rows.length}${B().ans[r.row] ? ' · sudah dikoreksi ✓' : ''}</small><b>${esc(r.name)}</b></div><button data-act="next" aria-label="Berikutnya">›</button></div>
      <div class="prog"><i style="width:${Math.round(doneCount() * 100 / lay.rows.length)}%"></i></div><p class="pr">${doneCount()} dari ${lay.rows.length} siswa selesai</p>
      <select id="stuSel" aria-label="Pilih siswa lain">${lay.rows.map((x, i) => `<option value="${i}"${i === stuIdx ? ' selected' : ''}>${i + 1}. ${esc(x.label)}${B().ans[x.row] ? ' ✓' : ''}</option>`).join('')}</select>
      ${Core.secs(c).map(sec).join('')}
      <div class="bar"><div class="tot" id="totBar"></div><button class="big pri" data-act="save">Simpan &amp; siswa berikutnya ›</button></div>`;
  }
  function live() {
    if (step !== 'koreksi' || !$('totBar')) return;
    const c = cfg(), keys = B().keys;
    Core.secs(c).filter(s => s.t === 'pg' && s.n > 0).forEach(s => {
      const e = document.querySelector(`[data-pm="${s.id}"]`), v = W[s.id], key = keys[s.id] || ''; if (!e) return;
      e.innerHTML = Array.from({ length: s.n }, (_, i) => {
        const ch = v[i] && v[i] !== '-' ? v[i] : '', st = ch ? (ch === key[i] ? 'ok' : 'no') : '';
        return `<span class="chip ${st}"><small>${s.start + i + 1}</small><b>${ch || '·'}</b></span>`;
      }).join('');
    });
    const r = Core.score(W, keys, c);
    $('totBar').innerHTML = `<big>${fmt(r.final)}</big><span>nilai</span><span class="mut">poin ${r.total} dari ${Core.maks(c)}${r.pgN ? ` · PG benar ${r.ok}/${r.pgN}` : ''}</span>`;
  }

  function scHasil() {
    if (!wb) return needFile;
    if (!lay) return needPoin;
    const c = cfg(), ok = keyFull();
    const rows = lay.rows.map((r, i) => {
      const a = B().ans[r.row], sc = a && ok ? Core.score(a, B().keys, c) : null;
      return `<tr data-act="row" data-i="${i}"><td>${i + 1}</td><td>${esc(r.label)}</td><td>${a ? sc ? sc.total : '✓' : '-'}</td><td><b>${sc ? fmt(sc.final) : '-'}</b></td></tr>`;
    }).join('');
    const fin = ok ? lay.rows.map(r => B().ans[r.row] ? Core.score(B().ans[r.row], B().keys, c).final : null).filter(x => x !== null) : [];
    const stat = fin.length ? `<div class="stats"><div><small>Rata-rata</small><b>${fmt(fin.reduce((x, y) => x + y, 0) / fin.length)}</b></div><div><small>Tertinggi</small><b>${fmt(Math.max(...fin))}</b></div><div><small>Terendah</small><b>${fmt(Math.min(...fin))}</b></div><div><small>Selesai</small><b>${doneCount()}/${lay.rows.length}</b></div></div>` : '';
    return head('📊', 'Hasil', 'Langkah 5 dari 5') + stat + `<p class="mut">${doneCount()} dari ${lay.rows.length} siswa sudah dikoreksi. Ketuk nama untuk memperbaiki.</p>
      <div class="scroll"><table><tr><th>No</th><th>Nama</th><th>Poin</th><th>Nilai</th></tr>${rows}</table></div>
      <button class="big pri" data-act="export">📥 Unduh Excel hasil koreksi</button>
      <button class="link danger" data-act="del">${delArm ? 'Yakin hapus? Ketuk lagi' : 'Hapus riwayat ini'}</button>`;
  }

  // ---------- aksi ----------
  function go(i, skip) {
    if (!lay || i < 0 || i >= lay.rows.length) return;
    if (dirty && !skip) {
      if (pgReady()) { if (!saveStu(false)) return; }
      else if (!confirm('Jawaban PG belum lengkap. Buang perubahan siswa ini?')) return;
    }
    if (document.activeElement) document.activeElement.blur();
    stuIdx = i; loadW(); renderScreen(); renderSteps();
  }
  function saveStu(adv = true) {
    const c = cfg();
    for (const b of pgs()) if (!okLetters(W[b.id], b.n)) { alert(`Jawaban ${lab(b)} harus tepat ${b.n} huruf (${L().split('').join(', ')}). Sekarang ${W[b.id].length} huruf.`); return false; }
    B().ans[lay.rows[stuIdx].row] = clone(W); dirty = false; touch();
    if (!adv) return true;
    if (stuIdx < lay.rows.length - 1) go(stuIdx + 1, true); else { step = 'hasil'; cur.data.step = step; render(); }
    return true;
  }
  function setStep(s) {
    if (s !== 'file' && !wb) s = 'file';
    if (step === 'koreksi' && dirty && s !== 'koreksi' && lay && pgReady()) saveStu(false);
    step = s; delArm = 0; if (cur.data.hasFile) { cur.data.step = s; touch(); } render();
  }
  async function doExport() {
    const c = cfg();
    if (!keyFull()) { alert('Kunci jawaban belum lengkap.'); return; }
    const idx = lay.rows.map((r, i) => i).filter(i => B().ans[lay.rows[i].row]);
    if (!idx.length) { alert('Belum ada siswa yang dikoreksi.'); return; }
    if (idx.length < lay.rows.length && !confirm(`${lay.rows.length - idx.length} siswa belum dikoreksi; barisnya dibiarkan seperti file asli. Lanjut unduh?`)) return;
    try {
      const out = await Core.exportXlsx(JSZip, buf, cur.data.sheet, lay, idx.map(i => { const r = lay.rows[i]; return { row: r.row, ...Core.score(B().ans[r.row], B().keys, c) }; }));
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
    const a = el.dataset.act, d = el.dataset, c = cur && cfg(), bi = () => c.blocks.findIndex(x => x.id === d.k);
    if (a === 'menu') document.body.classList.toggle('drawer');
    else if (a === 'new') newSession();
    else if (a === 'open') openSession(d.id);
    else if (a === 'retry') { failMsg = ''; init(); }
    else if (a === 'step') setStep(d.s);
    else if (a === 'preset') { cur.data.cfg = clone(PRESET[d.p]); cfgChanged(); renderScreen(); renderSteps(); }
    else if (a === 'add') { c.blocks.push({ id: 'b' + Math.random().toString(36).slice(2, 7), t: d.t, ...NEWB[d.t] }); cfgChanged(); renderScreen(); renderSteps(); }
    else if (a === 'rm') { if (c.blocks.length > 1) { c.blocks.splice(bi(), 1); cfgChanged(); renderScreen(); renderSteps(); } }
    else if (a === 'mv') { const i = bi(), j = i + +d.d; if (j >= 0 && j < c.blocks.length) { [c.blocks[i], c.blocks[j]] = [c.blocks[j], c.blocks[i]]; cfgChanged(); renderScreen(); } }
    else if (a === 'kchip') { const n = c.blocks[bi()].n, k = (B().keys[d.k] || '').padEnd(n, '-').split(''), cy = ['-', ...L().split('')]; k[+d.i] = cy[(cy.indexOf(k[+d.i]) + 1) % cy.length]; B().keys[d.k] = k.join(''); document.querySelector(`[data-kin="${d.k}"]`).value = B().keys[d.k].replace(/-+$/, ''); touch(); liveKey(); renderSteps(); }
    else if (a === 'cell') { const s = c.blocks[bi()], o = Core.opts(s), v = W[d.k]; v[+d.i] = o[(o.indexOf(v[+d.i]) + 1) % o.length]; dirty = true; el.querySelector('b').textContent = v[+d.i]; el.classList.toggle('x', v[+d.i] !== s.b); live(); }
    else if (a === 'prev') go(stuIdx - 1);
    else if (a === 'next') go(stuIdx + 1);
    else if (a === 'save') saveStu();
    else if (a === 'row') { stuIdx = +d.i; loadW(); setStep('koreksi'); }
    else if (a === 'export') doExport();
    else if (a === 'del') doDelete();
  });
  document.addEventListener('input', e => {
    const t = e.target, c = cur && cfg();
    if (t.dataset.pgin) { const s = c.blocks.find(x => x.id === t.dataset.pgin); W[s.id] = clean(t.value).slice(0, s.n); dirty = true; live(); }
    else if (t.dataset.kin) { const s = c.blocks.find(x => x.id === t.dataset.kin); B().keys[s.id] = clean(t.value).slice(0, s.n); touch(); liveKey(); renderSteps(); }
    else if (t.dataset.f) {
      const s = c.blocks.find(x => x.id === t.dataset.k), f = t.dataset.f, v = Math.max(0, parseInt(t.value, 10) || 0), q = x => document.querySelector(`[data-k="${s.id}"][data-f="${x}"]`);
      s[f] = v;
      if (s.t === 'pg' && f === 'hi') s.lo = v;
      if (s.t !== 'pg' && f === 'hi' && s.lo > v) { s.lo = v; q('lo').value = v; }
      if (s.t !== 'pg' && f === 'lo' && v > s.hi) { s.hi = v; q('hi').value = v; }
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
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.pgin) {
      e.preventDefault(); const all = [...document.querySelectorAll('[data-pgin]')], nx = all[all.indexOf(e.target) + 1]; if (nx) nx.focus(); else saveStu();
    }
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
