# Cek Akun Bodong 🔎

Tool web bahasa Indonesia buat cek risiko akun penjual Instagram sebelum transfer.

Masukkan username penjual → keluar **skor risiko 0–100** (makin tinggi makin berisiko)
plus alasannya dalam bahasa sederhana, dan hasilnya bisa dibagikan ke X / WhatsApp / Telegram.

> Ini skor risiko, **bukan vonis penipu**. Skor tinggi = hati-hati dan cek lebih jauh,
> bukan bukti seseorang menipu.

Dibuat untuk kontes **Mindcase Break the Feed** ($5.000, top 10 tool dengan user terbanyak).
Data profil publik Instagram diambil lewat [Mindcase API](https://mindcase.co)
(`POST /v1/data/instagram/profiles/run`, $0,002 per profil).

## Cara kerja

- `index.html` + `style.css` + `app.js` — frontend statis, tanpa build step, mobile-first.
- `api/check.js` — Vercel serverless function. Menerima `POST { username, anonId }`,
  memanggil Mindcase API dari sisi server, menghitung skor, mengembalikan JSON.
  API key **tidak pernah** sampai ke browser.
- Skor dihitung dari sinyal publik: centang biru, akun bisnis, followers/following/postingan,
  akun private, link di bio (marketplace vs WhatsApp saja vs pemendek URL), pola username,
  kata-kata janji berlebihan di bio, dan kapan terakhir posting.
- Proteksi: validasi username, rate limit 10 request/menit per IP, cache hasil 1 jam
  per username (hemat kredit API). Error ditampilkan apa adanya — tidak ada data palsu/demo.
- Penghitung user unik anonim: ID acak di `localStorage` dikirim bersama request cek dan
  dicatat di log function, plus Vercel Analytics (`/_vercel/insights/script.js`).

## Jalanin lokal

Butuh Node.js 18+.

```bash
# tes skor (tanpa network, tanpa API key)
npm test

# jalanin lokal seperti di Vercel
npm i -g vercel   # sekali saja
MINDCASE_API_KEY=isi_key_kamu vercel dev
```

Buka http://localhost:3000. Tanpa `MINDCASE_API_KEY`, halaman tetap tampil tapi
tombol Cek akan menjawab "kunci API belum dipasang" — memang disengaja.

## Deploy ke Vercel ($0)

1. Push repo ini ke GitHub.
2. Di [vercel.com](https://vercel.com) → **Add New → Project** → import repo ini.
   Framework preset: **Other**. Tidak ada build command, tidak ada output directory khusus.
3. Di **Settings → Environment Variables**, tambah:
   - `MINDCASE_API_KEY` = API key dari [console.mindcase.co](https://console.mindcase.co)
4. **Deploy**. Aktifkan juga **Analytics** di tab Analytics project-nya (gratis) supaya
   jumlah pengunjung tercatat.
5. Tes live: cek satu username beneran, pastikan skor + alasan keluar.

## Kontes

- Mindcase Break the Feed: submit link tool publik antara 26 Des 2026 – **18 Jan 2027 14:59 WIB**
  (17 Jan 23:59 PT) di [mindcase.co/break-the-feed](https://mindcase.co/break-the-feed).
- Tool harus tetap online dan publik sampai pengumuman pemenang 25 Jan 2027.
- Pemenang = 10 tool dengan user asli terbanyak. Bot/user palsu tidak dihitung.

## What's Next

- Tambah cek akun TikTok Shop / X dengan API Mindcase lain, skor yang sama.
- Riwayat perubahan username & umur akun kalau datanya tersedia.
- Halaman hasil per-username dengan gambar OG dinamis biar share-nya makin meyakinkan.
- Mode "cek link toko" untuk link marketplace palsu yang mirip aslinya.
- Laporan komunitas: user bisa menandai akun yang terbukti menipu (dengan bukti), ditinjau manual.
