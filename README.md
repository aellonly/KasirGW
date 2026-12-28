<p align="center"><img src="icon.svg" width="88" alt=""></p>
<h1 align="center">KasirGW</h1>
<p align="center">Aplikasi kasir tanpa internet untuk HP, tablet Android, dan komputer Windows.</p>
<p align="center">
  <a href="https://github.com/aellonly/KasirGW/releases/latest"><b>Unduh</b></a> ·
  <a href="https://github.com/aellonly/KasirGW/issues">Laporkan masalah</a>
</p>
<p align="center">
  <a href="https://github.com/aellonly/KasirGW/releases/latest"><img src="https://img.shields.io/github/v/release/aellonly/KasirGW?label=versi" alt="Versi terbaru"></a>
  <a href="https://github.com/aellonly/KasirGW/actions/workflows/ci.yml"><img src="https://github.com/aellonly/KasirGW/actions/workflows/ci.yml/badge.svg" alt="Hasil pemeriksaan otomatis"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/lisensi-MIT-blue" alt="Lisensi MIT"></a>
</p>

![Layar kasir di komputer: daftar produk di kiri, keranjang dengan pilihan ukuran dan tambahan di kanan](docs/kasir.png)

<p align="center">
  <img src="docs/hp-kasir.png" width="32%" alt="Layar kasir di HP dengan tema gelap">
  <img src="docs/hp-bayar.png" width="32%" alt="Layar bayar: uang diterima dan kembalian">
  <img src="docs/hp-struk.png" width="32%" alt="Pembayaran lunas dengan nomor antrean dan tombol bagikan struk">
</p>

![Laporan penjualan hari ini: uang diterima, target harian, laba bersih, dan grafik per jam](docs/laporan.png)

## Fitur

- **Jualan cepat.** Ubah jumlah langsung di kartu produk, pindai barcode, beri diskon, pisah pesanan, atau simpan untuk dilanjutkan nanti.
- **Varian, grosir, dan promo.** Ukuran dan topping dengan harga sendiri, harga lebih murah untuk pembelian banyak, dan promo bertanggal.
- **Jenis pesanan.** Makan di tempat, bawa pulang, atau buatan sendiri, lengkap dengan catatan cepat dan cetakan pesanan untuk dapur.
- **Diskon tersimpan.** Diskon bernama dengan minimal belanja, dan batas diskon kasir tanpa PIN.
- **Cara bayar lengkap.** Tunai dengan hitungan kembalian, QRIS, transfer, kartu, atau cara bayar sendiri. Bisa juga sebagian tunai dan sisanya cara lain.
- **Struk.** Bagikan sebagai gambar atau teks, atau cetak ke printer ESC/POS 58 dan 80 mm. Logo di struk gambar dan nomor antrean bisa dinyalakan.
- **Pelanggan dan poin.** Riwayat belanja, kontak, dan poin yang bisa ditukar menjadi potongan harga.
- **Stok dan kas.** Barang masuk dengan modal rata-rata, stok opname, tanggal kedaluwarsa, nilai stok, buka dan tutup kas, serta selisih uang.
- **Kalender pemasukan.** Lihat pemasukan setiap tanggal dalam sebulan, lalu ketuk satu tanggal untuk membuka rincian dan transaksinya.
- **Laporan.** Uang diterima, laba kotor, jam ramai, serta produk menurut jumlah, omzet, atau laba. Bisa diekspor ke CSV.
- **Bon dan pengeluaran.** Catat pembeli yang bayar nanti, terima cicilan, dan lihat laba bersih setelah pengeluaran.
- **14 warna tema.** Masing-masing dengan mode terang dan gelap.
- **PIN pemilik.** Mengunci laporan, harga modal, pembatalan, dan pengaturan.
- **Data milikmu.** Tersimpan di perangkat, dicadangkan otomatis setiap hari di perangkat itu, dan bisa disimpan ke berkas.

## Yang perlu diketahui

- Data antarperangkat tidak tersinkron otomatis.
- Data hanya ada di perangkat. Cadangan otomatis ikut hilang jika perangkatnya hilang, jadi **simpan cadangan ke luar perangkat secara rutin.**
- Cetak ke printer dan pindai kamera belum diuji di perangkat asli. Kalau ada kendala, [laporkan di Issues](https://github.com/aellonly/KasirGW/issues).

## Pasang di HP

1. Unduh berkas `.apk` dari [halaman rilis](https://github.com/aellonly/KasirGW/releases/latest) lewat HP, lalu buka.
2. Izinkan pemasangan dari sumber ini jika Android bertanya.
3. Isi nama usaha, jenis usaha, dan pajak. Setelah itu langsung bisa berjualan.

Butuh Android 8 atau lebih baru. Pindai barcode dengan kamera butuh Google Play Services, dan internet sekali saat pertama dipakai.

## Pasang di Windows

Unduh berkas `-Windows.exe` dari [halaman rilis](https://github.com/aellonly/KasirGW/releases/latest), lalu jalankan. Tidak butuh hak administrator. Pemasangnya belum bertanda tangan digital, jadi Windows bisa menampilkan peringatan SmartScreen.

| Tombol | Guna |
| --- | --- |
| F2 | Cari produk |
| F9 | Bayar |
| Enter | Selesaikan pembayaran, lalu transaksi baru |
| Esc | Tutup lembar |

Printer struk USB atau Bluetooth dipasang dulu di Windows, lalu dipilih di **Atur**, **Printer**, **Printer Windows**.

## Pindah dari versi "Kasir" 1.0.0

KasirGW memakai identitas baru (`id.web.kasirgw`), jadi terpasang sebagai aplikasi terpisah. Di aplikasi lama buka **Atur**, **Cadangan dan data**, **Simpan cadangan**. Lalu di layar awal KasirGW pilih **Sudah punya cadangan? Pulihkan**. Setelah datanya benar, hapus aplikasi lama.

## Mengatur aplikasi

Semua ada di menu **Atur**, tanpa mengubah kode:

| Menu | Isinya |
| --- | --- |
| Profil usaha | Nama, alamat, telepon |
| Pajak dan layanan | Nama dan besar pajak, termasuk atau di luar harga, biaya layanan |
| Cara bayar | Tunai, QRIS (dengan gambar), transfer, kartu, cara bayar sendiri, pembulatan tunai |
| Pesanan | Jenis pesanan, catatan cepat, wajib nama pelanggan atau kasir |
| Diskon tersimpan | Nama, besar, dan minimal belanja |
| Kasir, kas, dan stok | Nama kasir, wajib buka kas, boleh jual saat stok habis |
| Poin pelanggan | Belanja untuk 1 poin dan nilai tukarnya |
| Isi struk | Logo, nomor antrean, nama kasir, jumlah hemat, tulisan atas, penutup, awalan nomor |
| Printer | Bluetooth (Android), printer Windows, atau Wi-Fi, kertas 58 atau 80 mm, cetak otomatis sampai 3 lembar, pesanan dapur, laci uang |
| PIN pemilik | Mengunci laporan, harga modal, produk, pembatalan, dan pengaturan |
| Akses kasir | Batas diskon, izin membatalkan, lama kunci otomatis |
| Layar kasir | Kartu, kartu besar, atau daftar, urutan, foto, bunyi, getar, layar tetap menyala |
| Tampilan | Tema, ukuran tampilan, tanpa animasi |
| Cadangan dan data | Simpan, pulihkan (termasuk dari cadangan otomatis), atau hapus semua data |

Produk bisa diimpor sekaligus dari CSV dengan judul kolom `nama,harga,modal,kategori,barcode,stok,satuan`. Hanya nama dan harga yang wajib.

PIN yang lupa tidak bisa dipulihkan.

## Membuat pemasang

```powershell
npm run apk
```

```powershell
npm run windows
```

Hasilnya masuk ke folder `rilis`. Skrip APK memakai JDK, SDK, dan NDK di `%LOCALAPPDATA%\Android`, atau lokasi di `JAVA_HOME`, `ANDROID_HOME`, dan `NDK_HOME`.

Build pertama membuat kunci tanda tangan: `kasir.jks` dan `keystore.properties` di `src-tauri/gen/android`. **Simpan salinan keduanya di tempat aman.** Tanpa kunci itu, aplikasi yang sudah terpasang tidak bisa diperbarui. Keduanya sengaja tidak ikut ke git.

## Mengembangkan

Inti dan databasenya Rust (SQLite), tampilannya React, disatukan dengan Tauri 2. Butuh Rust dan Node.js, lalu jalankan `npm install` sekali.

| Perintah | Guna |
| --- | --- |
| `npm run dev:core` lalu `npm run dev` | Membuka tampilan di browser (`localhost:1420`) dengan inti Rust asli |
| `npm run windows:dev` | Menjalankan aplikasi Windows sambil mengembangkan |
| `npm run android:dev` | Menjalankan di HP yang tersambung USB |
| `npm test` | Menguji inti Rust |
| `npm run lisensi` | Memperbarui daftar lisensi setelah pustaka berubah |

| Lokasi | Isi |
| --- | --- |
| `src/tokens.css` | Huruf, sudut, dan gerak |
| `scripts/tema.mjs` | Semua warna tema. Tambah satu baris, lalu jalankan `npm run tema` |
| `src/changelog.ts` | Isi menu Yang baru. Tulis versi terbaru paling atas |
| `src/screens` | Layar aplikasi |
| `crates/core` | Harga, stok, kas, laporan, struk, dan database |
| `crates/core/src/config.rs` | Daftar pengaturan beserta nilai bawaannya |
| `src/lib/motion.ts` | Animasi. Mengikuti pengaturan pengurangan gerak perangkat |
| `src/lib/receipt.ts` | Struk berupa gambar |
| `src-tauri` | Penghubung ke perangkat: berkas, printer, berbagi |
| `src-tauri/gen/android/.../DevicePlugin.kt` | Printer Bluetooth, berbagi, dan bilah sistem |

## Sebelum merilis

1. Naikkan `version` di `src-tauri/tauri.conf.json`.
2. Jika susunan database berubah, naikkan `SCHEMA` dan tambah langkah baru di `migrate` (`crates/core/src/store.rs`). Jangan mengubah langkah lama.
3. Jalankan `npm test`, `npm run apk`, dan `npm run windows`.
4. Pasang di atas versi sebelumnya pada satu HP dan satu komputer, lalu pastikan data lama masih ada.

GitHub Actions menguji inti, tampilan, dan aplikasi Windows di setiap perubahan. APK dibangun di komputer sendiri, karena kunci tanda tangannya tidak disimpan di GitHub.

## Lisensi

KasirGW memakai [lisensi MIT](LICENSE): bebas dipakai, diubah, dan disebarkan asal pemberitahuan hak ciptanya disertakan. Lisensi pustaka yang dipakai ada di [src/lisensi.txt](src/lisensi.txt).
