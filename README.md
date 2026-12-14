# HaloBook · Reservasi Salon

Aplikasi reservasi HaloBook untuk pembeli di `/` dan mitra salon di `/mitra`. Keduanya memakai server Node.js dan database SQLite yang sama, dengan sesi masuk terpisah.

## Menjalankan aplikasi

1. Buka folder project ini di VS Code.
2. Pastikan Node.js 24 atau lebih baru tersedia:

   ```powershell
   node -v
   ```

3. Dari **Terminal → New Terminal**, jalankan:

   ```powershell
   node server.js
   ```

   Tidak perlu `npm install`. Database SQLite dan tabel dibuat otomatis.
4. Buka [http://localhost:3000](http://localhost:3000) untuk portal pelanggan atau [http://localhost:3000/mitra](http://localhost:3000/mitra) untuk portal mitra.

Biarkan terminal berjalan selama aplikasi digunakan. Tekan **Ctrl+C** untuk menghentikan server. Jangan membuka file HTML langsung atau menggunakan Live Server; aplikasi memerlukan API Node.js.

## Fitur portal mitra

- Daftar akun mitra atau masuk dengan email dan password.
- Memperbarui profil salon, kategori, wilayah, alamat, foto salon, dan pin lokasi di peta.
- Menambah, mengubah, atau menonaktifkan layanan di katalog. Foto layanan JPG, PNG, atau WebP maksimal 2 MB.
- Mengatur jam buka dan tutup mingguan atau menandai hari libur.
- Melihat booking pelanggan, menerima atau menolak dengan alasan, mengusulkan jadwal baru, dan menandai booking diterima sebagai selesai setelah waktu layanan berakhir.
- Usulan jadwal ulang menunggu persetujuan pelanggan. Selama menunggu, waktu yang diusulkan tetap menahan slot; pelanggan dapat menerima atau menolak usulan dari halaman pesanannya.
- Membuka portal pelanggan untuk melihat katalog salon.
- Melihat rating rata-rata dan ulasan terbaru dari pembeli.

## Fitur portal pembeli

- Cari salon atau layanan, gunakan filter wilayah, atau urutkan salon menurut rating, harga mulai, atau jarak jika lokasi perangkat aktif.
- Lihat foto layanan, jam operasional, ulasan, dan tautan lokasi salon di Google Maps.
- Ajukan booking dan tanggapi usulan jadwal baru dari mitra lewat **Pesanan saya**.
- Beri rating 1–5 bintang dengan ulasan opsional setelah mitra menandai booking **Selesai**. Setiap booking dapat diberi satu ulasan. Rating, ulasan, dan nama depan pembeli muncul di halaman salon.

## Demo lokal

Pada penggunaan pertama, server mencetak email dan password acak untuk akun mitra contoh. Simpan kredensial itu dari terminal, atau daftar sebagai mitra melalui `/mitra`. Untuk uji booking, buka beranda sebagai pelanggan dan daftar dengan email yang berbeda.

Buka kedua portal dari alamat server yang sama. Di **Booking Masuk → Aktif**, mitra melihat booking yang masih berjalan untuk salonnya, termasuk booking mendatang. **Riwayat** memuat booking dari hari sebelumnya dan pesanan yang selesai, ditolak, atau dibatalkan. Dashboard mitra dan **Pesanan saya** mengambil perubahan pesanan setiap lima detik saat halaman sedang ditampilkan.

Server menambahkan biaya platform **Rp10.000 sekali per booking**. Harga dan durasi layanan disimpan sebagai snapshot pada booking. Booking yang menunggu, menunggu konfirmasi jadwal, atau diterima menahan slot; server memeriksa benturan jadwal saat pelanggan membuat pesanan dan saat mitra mengusulkan waktu baru.

## Struktur

- `server.js` — server HTTP, API pelanggan/mitra, autentikasi sesi, booking, dan penyajian halaman.
- `db.js` — skema SQLite dan data contoh; database disimpan di `data/halobook.sqlite` secara default.
- `public/index.html`, `public/app.js`, `public/style.css` — portal pelanggan.
- `public/mitra.html`, `public/mitra.js`, `public/mitra.css` — dashboard mitra dengan tampilan mobile yang dipertahankan.
- `public/brand/` — logo HaloBook.
- `public/photos/` — foto ilustrasi salon.
- `public/location.js` — pemilih lokasi di profil dan pendaftaran mitra.
- `test/booking.test.js` — tes integrasi API menggunakan database sementara.

Jalankan pengujian dengan:

```powershell
node --test test\booking.test.js
```

Tes menggunakan database sementara dan tidak mengubah database lokal.

## Batasan dan data

- Verifikasi email belum diaktifkan.
- Belum ada pembayaran online atau pencairan dana.
- Promo, balasan ulasan, dan booking manual belum tersedia.
- Koordinat dan alamat salon contoh hanya untuk demo. Peta memerlukan koneksi internet.
- Jangan membagikan folder `data/` karena berisi akun, sesi, dan booking lokal. Untuk backup, hentikan server lalu salin folder itu.
- Server lokal secara default hanya menerima koneksi dari komputer ini. Untuk hosting, siapkan HTTPS, penyimpanan persisten, dan `COOKIE_SECURE=1`.
