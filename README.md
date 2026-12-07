# HaloBook · Pelanggan dan Mitra Salon

Aplikasi reservasi berbasis Node.js 24 dan SQLite. Antarmuka berbahasa Indonesia, memakai logo dan warna HaloBook kelompok. Berjalan lokal di Windows, macOS atau Linux. Email dipakai untuk masuk. Verifikasi melalui email belum diaktifkan.

## Jalankan dari VS Code di Windows

1. Ekstrak ZIP. Di VS Code pilih **File → Open Folder** dan pilih folder **HaloBook** yang berisi `package.json`.
2. Buka **Terminal → New Terminal**, ketik `node -v`. Gunakan Node.js 24.x. Jika memakai nvm-windows, instal dan pilih versi 24 yang tersedia di nvm.
3. Ketik **`node server.js`**. Tidak perlu npm install, PHP, XAMPP, Firebase, atau membuat tabel secara manual.
4. Buka **http://localhost:3000**. Biarkan terminal berjalan selama demo. Tekan Ctrl+C untuk berhenti. Live Server VS Code hanya melayani file statis; halaman HaloBook perlu server Node untuk mengakses API.
5. Pada proses pertama, terminal mencetak email dan password acak untuk tiga mitra contoh. Simpan untuk mengelola salon contoh. Kamu juga bisa langsung daftar sebagai mitra baru.

## Demo pembeli dan mitra

- Buka **http://localhost:3000/mitra**, atau pilih **Masuk mitra** dari beranda. Daftar sebagai mitra, lalu isi profil, wilayah, alamat dan, bila ada, titik lokasi. Di **Studio salon → Tambah layanan**, buat Wolf Cut, Rp45.000, 45 menit. Mitra bisa menambahkan atau mengganti foto setiap layanan dan foto profil salon dengan file JPG, PNG, atau WebP hingga 2 MB.
- Buka **http://localhost:3000/** untuk melihat katalog sebagai pembeli. Dari studio, gunakan **Lihat halaman pembeli** untuk menuju katalog. Sesi pembeli dan mitra terpisah, jadi keduanya bisa dibuka dari browser yang sama. Untuk mengajukan pesanan, daftar sebagai pembeli dengan email berbeda.
- Di **Edit profil dan lokasi salon → Pilih lokasi di peta**, klik atau geser pin, lalu simpan profil. Peta dimuat melalui internet. Pembeli bisa klik **Maps** di kartu salon atau alamat di halaman detail untuk membuka pin di Google Maps. Pilih **Gunakan alamat tanpa pin** jika ingin Google Maps mencari alamat yang ditulis di profil.
- Di **Jadwal salon**, tentukan jam buka dan tutup untuk tiap hari atau kosongkan centang **Buka** saat libur. Pengaturan ini berulang setiap minggu. Jam tutup **00:00** berarti tengah malam di akhir hari itu.
- Pilih layanan, tanggal dan jam yang masih tersedia. Cek total dan klik **Ajukan booking**. Lihat status **Menunggu** di **Pesanan**.
- Kembali ke jendela mitra. Buka **Pesanan** atau klik **Perbarui**. Tekan **Terima**, atau **Tolak** dan tulis alasan. Klik **Perbarui** di sisi pelanggan untuk melihat hasilnya.
- Untuk rekomendasi terdekat, izinkan akses lokasi saat menekan **Salon terdekat**. Jarak garis lurus dihitung di browser. Filter wilayah tetap tersedia jika izin lokasi ditolak. Gunakan localhost atau HTTPS untuk lokasi browser. Koordinat dan alamat tiga salon bawaan adalah contoh di Surabaya.

## Harga dan status

Harga layanan ditentukan mitra. Server menambahkan **Rp10.000 sekali per pesanan**. Harga mulai di kartu pelanggan sudah memperhitungkan fee. Pada detail ditampilkan harga dasar per layanan dan biaya terpisah. Wolf Cut Rp45.000 menghasilkan total Rp55.000. Tambahkan Hair Wash Rp20.000 dalam booking yang sama dan totalnya Rp75.000. Pesanan hanya boleh berisi layanan dari satu salon. Harga, nama, dan durasi disalin saat memesan sehingga riwayat tidak berubah ketika mitra mengedit katalog.

Satu salon melayani satu booking pada waktu yang sama. Jam awalnya 09.00–21.00 WIB setiap hari dan bisa diatur oleh mitra. Pilihan jam mulai berjarak 15 menit sejak salon buka. Seluruh layanan dalam pesanan harus selesai sebelum atau tepat saat salon tutup. Perubahan jam berlaku untuk booking baru. Pesanan yang sudah dibuat mengikuti jadwal pesanannya. Pesanan menunggu dan diterima menahan jadwal. Slot yang bertumpuk ditolak oleh server. Pelanggan dapat membatalkan selama masih menunggu. Pesanan ditolak atau dibatalkan melepas slot. Permintaan yang belum dijawab saat waktu mulai tiba ditandai ditolak ketika data pesanan diakses. Pesanan diterima bisa ditandai selesai oleh mitra setelah waktu layanan berakhir. Fee adalah komponen harga, belum ada pembayaran online atau pencairan dana.

## Struktur dan data

- `server.js` — API akun, katalog, pencarian jadwal, booking dan status.
- `db.js` — skema SQLite dan contoh data awal. `data/halobook.sqlite` dibuat otomatis. Akun, sesi, layanan dan booking tetap ada setelah server dimatikan. Jangan kirim folder data berisi akun asli.
- `public/` — HTML, CSS, JavaScript, logo asli kelompok, dan foto ilustrasi.
- `test/booking.test.js` — uji integrasi dengan database sementara. Jalankan `npm test`.
- Server menggunakan hash password scrypt dengan salt, cookie sesi HttpOnly, pemeriksaan pemilik salon dan pemilik pesanan. Server menghitung harga dan mengecek benturan saat menyimpan transaksi.
- Untuk backup lokal, hentikan server dahulu lalu salin folder data. Untuk hosting permanen, gunakan penyimpanan persisten, HTTPS dan COOKIE_SECURE=1. Default server hanya bisa diakses dari laptop sendiri. Aplikasi ZIP ini terpisah dari demo publik sebelumnya.
