# KasirGW

Aplikasi kasir untuk HP, tablet Android, dan komputer Windows ([kasirgw.web.id](https://kasirgw.web.id)). Inti dan databasenya Rust, tampilannya React, disatukan dengan Tauri 2. Bekerja tanpa internet, dan semua data tersimpan di perangkat. Data antarperangkat tidak tersinkron otomatis.

## Pasang di HP

1. Unduh berkas `.apk` dari [halaman rilis](https://github.com/aellonly/KasirGW/releases/latest) lewat HP, lalu buka.
2. Izinkan pemasangan dari sumber ini jika Android bertanya.
3. Isi nama usaha, jenis usaha, dan pajak. Setelah itu langsung bisa berjualan.

Butuh Android 8 atau lebih baru. Pindai barcode dengan kamera butuh Google Play Services, dan internet sekali saat pertama dipakai.

## Pindah dari versi "Kasir" 1.0.0

KasirGW memakai identitas baru (`id.web.kasirgw`), jadi terpasang sebagai aplikasi terpisah. Di aplikasi lama buka **Atur**, **Cadangan dan data**, **Simpan cadangan**. Lalu di layar awal KasirGW pilih **Sudah punya cadangan? Pulihkan**. Setelah datanya benar, hapus aplikasi lama.

## Pasang di Windows

Unduh berkas `-Windows.exe` dari [halaman rilis](https://github.com/aellonly/KasirGW/releases/latest), lalu jalankan. Tidak butuh hak administrator. Pemasangnya belum bertanda tangan digital, jadi Windows bisa menampilkan peringatan SmartScreen.

| Tombol | Guna |
| --- | --- |
| F2 | Cari produk |
| F9 | Bayar |
| Enter | Selesaikan pembayaran, lalu transaksi baru |
| Esc | Tutup lembar |

Printer struk USB atau Bluetooth dipasang dulu di Windows, lalu dipilih di **Atur**, **Printer**, **Printer Windows**.

## Mengatur aplikasi

Semua ada di menu **Atur**, tanpa mengubah kode:

| Menu | Isinya |
| --- | --- |
| Profil usaha | Nama, alamat, telepon |
| Pajak dan layanan | Nama dan besar pajak, termasuk atau di luar harga, biaya layanan |
| Cara bayar | Tunai, QRIS (dengan gambar), transfer, kartu, cara bayar sendiri, pembulatan tunai |
| Kasir, kas, dan stok | Nama kasir, wajib buka kas, boleh jual saat stok habis |
| Isi struk | Tulisan atas, penutup, awalan nomor |
| Printer | Bluetooth (Android), printer Windows, atau Wi-Fi, kertas 58 atau 80 mm, cetak otomatis, laci uang |
| PIN pemilik | Mengunci laporan, harga modal, produk, pembatalan, dan pengaturan |
| Tampilan | Tema terang atau gelap, foto produk |
| Cadangan dan data | Simpan, pulihkan, atau hapus semua data |

Produk bisa diimpor sekaligus dari CSV dengan judul kolom `nama,harga,modal,kategori,barcode,stok,satuan`. Hanya nama dan harga yang wajib.

**Simpan cadangan secara rutin.** PIN yang lupa tidak bisa dipulihkan.

## Membuat pemasang

```powershell
npm run apk
```

```powershell
npm run windows
```

Hasilnya masuk ke folder `rilis`. Skrip APK memakai JDK, SDK, dan NDK di `%LOCALAPPDATA%\Android`, atau lokasi di `JAVA_HOME`, `ANDROID_HOME`, dan `NDK_HOME`.

Build pertama membuat kunci tanda tangan: `kasir.jks` dan `keystore.properties` di `src-tauri/gen/android`. **Simpan salinan keduanya di tempat aman.** Tanpa kunci itu, aplikasi yang sudah terpasang tidak bisa diperbarui. Keduanya sengaja tidak ikut ke git.

Untuk versi baru, naikkan `version` di `src-tauri/tauri.conf.json`.

## Mengembangkan

| Perintah | Guna |
| --- | --- |
| `npm run dev:core` lalu `npm run dev` | Membuka tampilan di browser (`localhost:1420`) dengan inti Rust asli |
| `npm run windows:dev` | Menjalankan aplikasi Windows sambil mengembangkan |
| `npm run android:dev` | Menjalankan di HP yang tersambung USB |
| `npm test` | Menguji inti Rust |
| `npm run lisensi` | Memperbarui daftar lisensi setelah pustaka berubah |

| Lokasi | Isi |
| --- | --- |
| `src/tokens.css` | Warna, huruf, dan ukuran. Ubah di sini untuk mengganti gaya |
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
