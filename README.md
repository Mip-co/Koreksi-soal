# Koreksi Ujian (versi web)

Versi HTML/CSS/JS dari aplikasi Python "Koreksi STS". Berjalan penuh di browser (HP maupun desktop),
tanpa server dan tanpa unggah data ke mana pun. Cocok untuk GitHub Pages.

## Pasang di GitHub Pages
1. Buat repository baru, unggah `index.html`, `style.css`, `core.js`, `app.js`.
2. Settings > Pages > Source: branch `main`, folder `/ (root)`.
3. Buka `https://<username>.github.io/<nama-repo>/`.

Bisa juga dibuka langsung dari `index.html` di komputer (butuh internet untuk memuat SheetJS dan JSZip dari cdnjs).

## Alur
1. **Pengaturan**: jumlah soal PG / Isian / Essay, poin benar dan salah tiap bagian, jumlah pilihan jawaban.
   Ada preset SAS (25/10/5) dan STS (10/5/5). Tersimpan di browser.
2. **File & Hasil**: pilih `.xlsx`, pilih sheet, Muat data. Struktur dideteksi dari header nomor soal 1..N.
3. **Kunci**: ketik kunci PG, simpan.
4. **Koreksi**: ketik jawaban PG, tandai Isian/Essay Benar (B) atau Salah (S), simpan. Otomatis pindah ke siswa berikutnya.
5. **File & Hasil > Unduh hasil**: file baru berisi poin per soal. File asli tidak diubah.

Nilai akhir = total poin / skor maksimal x 100. Rumus Jml/Nilai di Excel dipertahankan (Excel menghitung ulang saat dibuka).
Penulisan memakai penambalan XML sheet, jadi logo, format, merged cells, dan pengaturan cetak tetap utuh.

Jawaban yang sudah disimpan tersimpan di browser (per nama file + sheet), jadi aman bila halaman ditutup.
File Excel harus dipilih ulang saat membuka lagi.

## Berkas
- `core.js`: penilaian, deteksi sheet, penulisan XLSX (tanpa DOM)
- `app.js`: antarmuka
