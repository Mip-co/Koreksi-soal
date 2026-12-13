# Koreksi Ujian v2 (riwayat + Supabase)

Aplikasi koreksi ujian berbasis web. Riwayat, kunci, poin, jawaban, dan file Excel tersimpan di Supabase,
jadi bisa dilanjutkan dari HP atau laptop mana pun.

## Pasang (sekali saja)
1. Supabase: buat project, buka SQL Editor, tempel isi `supabase.sql`, klik Run.
2. Supabase: Project Settings > API. Salin Project URL dan anon key (atau publishable key).
3. Buka `config.js`, tempel keduanya.
4. Unggah `index.html`, `style.css`, `config.js`, `core.js`, `app.js` ke repository GitHub, lalu aktifkan
   Settings > Pages (branch main, folder root).

## Catatan penting
- Tanpa login: siapa pun yang punya link halaman DAN key bisa membaca data. Jangan bagikan link ke sembarang orang.
  Untuk lebih aman bisa ditambah login di tahap berikutnya.
- Project Supabase gratis dijeda bila beberapa hari tidak aktif. Saat itu layar menampilkan
  "Jika teks ini muncul hubungi aa". Aktifkan lagi lewat dashboard Supabase (Restore project).
- File asli Excel tidak pernah diubah. Hasil diunduh sebagai file baru.
- Bagian soal (Pilihan Ganda, Isian, Essay) boleh ditambah, diulang, dan dipindah urutannya di langkah Poin.
