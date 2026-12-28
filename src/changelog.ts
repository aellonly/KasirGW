export type Release = { version: string; date: string; items: [string, string][] }

/** Versi terbaru ditulis paling atas. Tampil di Atur, lalu Yang baru. */
export const changelog: Release[] = [
  {
    version: '2.1.0',
    date: '2026-12-27',
    items: [
      ['Jenis pesanan', 'Makan di tempat, bawa pulang, atau buatanmu sendiri. Tampil di struk dan Laporan. Nyalakan di Atur, lalu Pesanan.'],
      ['Diskon tersimpan', 'Siapkan diskon seperti Member, lengkap dengan minimal belanja. Kasir tinggal memilih.'],
      ['Perbaiki transaksi', 'Salah input? Buka transaksinya di Riwayat, ketuk Perbaiki, dan isinya kembali ke layar kasir.'],
      ['Akses kasir', 'Batasi diskon tanpa PIN, izinkan kasir membatalkan, dan atur lama kunci otomatis.'],
      ['Catatan cepat', 'Tombol seperti Tidak pedas, supaya tidak perlu mengetik.'],
      ['Pesanan dapur', 'Cetak daftar pesanan tanpa harga setelah bayar. Nyalakan di Printer.'],
      ['Struk lebih lengkap', 'Cetak sampai 3 lembar, total berhuruf besar, nama kasir bisa disembunyikan, dan jumlah hemat.'],
      ['Tiga bentuk layar kasir', 'Kartu, kartu besar, atau daftar rapat untuk toko dengan banyak produk.'],
      ['Ukuran tampilan', 'Perbesar atau perkecil seluruh aplikasi, dan matikan animasi untuk HP lama.'],
      ['Tanggal kedaluwarsa', 'Produk diingatkan 30 hari sebelumnya di menu Produk.'],
      ['Sembunyikan produk', 'Untuk menu yang sedang tidak dijual. Produk yang habis juga bisa hilang otomatis dari kasir.'],
      ['Nilai stok', 'Jumlah modal yang tersimpan di barang, di menu Produk.'],
      ['Laporan baru', 'Rata-rata per hari dalam seminggu, pelanggan teratas, dan persentase laba.'],
      ['Wajib nama dan kasir', 'Tahan pembayaran sampai nama pelanggan atau kasirnya diisi.'],
      ['Layar tetap menyala dan getar', 'Keduanya ada di Atur, lalu Layar kasir. Getar hanya di Android.'],
    ],
  },
  {
    version: '2.0.0',
    date: '2026-12-26',
    items: [
      ['Varian dan tambahan', 'Ukuran, rasa, atau topping dengan harga sendiri. Kasir memilihnya saat produk diketuk.'],
      ['Harga grosir', 'Harga satuan turun sendiri saat jumlah belinya tercapai.'],
      ['Promo bertanggal', 'Harga khusus yang mulai dan berakhir otomatis.'],
      ['Bayar campur', 'Sebagian tunai, sisanya QRIS, transfer, kartu, atau bon.'],
      ['Pisah pesanan', 'Bayar sebagian barang dulu, sisanya tersimpan.'],
      ['Data pelanggan', 'Kontak, total belanja, dan riwayat setiap pelanggan. Buka di Riwayat.'],
      ['Poin pelanggan', 'Kumpulkan poin dari belanja dan tukar jadi potongan harga. Nyalakan di Atur.'],
      ['Barang masuk', 'Catat belanja banyak barang sekaligus. Harga modal dirata-rata otomatis.'],
      ['Stok opname', 'Cocokkan stok di rak dengan catatan, lengkap dengan selisihnya.'],
      ['Ubah banyak harga', 'Naikkan atau turunkan harga satu kategori, dengan pratinjau.'],
      ['Gandakan produk', 'Buat produk mirip tanpa mengisi ulang semuanya.'],
      ['Laporan lebih rinci', 'Produk menurut omzet atau laba, penjualan per kategori, dan produk yang tidak terjual.'],
      ['Logo dan nomor antrean', 'Pasang keduanya di Atur, lalu Isi struk.'],
      ['Hitung per pecahan', 'Hitung isi laci per lembar saat buka dan tutup kas.'],
      ['Perbaikan Laporan', 'Layar tidak lagi berhenti saat pindah dari Hari ini ke 7 hari atau Bulan ini.'],
      ['Cadangan otomatis', 'Tujuh hari terakhir tersimpan di perangkat dan bisa dipulihkan.'],
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-26',
    items: [
      ['14 warna tema', 'Semuanya punya mode terang dan gelap. Pilih di Atur, lalu Tampilan.'],
      ['Bon pelanggan', 'Catat pembeli yang bayar nanti, terima cicilan, dan kirim tagihan. Nyalakan Bon di Atur, lalu Cara bayar.'],
      ['Pengeluaran dan laba bersih', 'Catat sewa, gaji, atau belanja bahan di Laporan. Laba bersih dihitung otomatis.'],
      ['Target harian', 'Lihat sejauh mana penjualan hari ini. Isi targetnya di Profil usaha.'],
      ['Perbandingan penjualan', 'Laporan menampilkan penjualan pada hari atau rentang sebelumnya.'],
      ['Ringkasan siap kirim', 'Bagikan isi laporan sebagai teks, misalnya ke WhatsApp.'],
      ['Penjualan per kasir', 'Muncul di Laporan jika kasirnya lebih dari satu.'],
      ['Jual lagi', 'Buka transaksi di Riwayat, lalu ulangi pesanannya dengan sekali tekan.'],
      ['Daftar belanja', 'Bagikan daftar produk yang stoknya menipis dari menu Produk.'],
      ['Urutan produk', 'Urutkan layar kasir menurut nama, paling laku, atau harga.'],
      ['Catatan pesanan', 'Tulis catatan saat membayar. Catatannya ikut tercetak di struk.'],
      ['Bunyi', 'Bunyi pendek saat produk masuk pesanan. Nyalakan di Tampilan.'],
      ['Tanggal cadangan terakhir', 'Menu Atur mengingatkan jika cadangan sudah lebih dari 7 hari.'],
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-26',
    items: [
      ['Kalender pemasukan', 'Lihat penjualan setiap tanggal, lalu ketuk satu tanggal untuk rinciannya.'],
      ['Pilih tanggal di Riwayat', 'Cari transaksi pada hari tertentu.'],
      ['Kas masuk dan keluar', 'Ikut tampil di Laporan.'],
    ],
  },
  {
    version: '1.1.2',
    date: '2026-12-26',
    items: [
      ['PIN pemilik lebih aman', 'Terkunci setelah 5 menit tidak dipakai, dan salah PIN berulang harus menunggu.'],
      ['Data lebih terjaga', 'Aplikasi menolak membuka data dari versi yang lebih baru.'],
      ['Impor CSV', 'Stok dengan titik ribuan terbaca, dan barcode yang rusak dijelaskan.'],
    ],
  },
  {
    version: '1.1.1',
    date: '2026-12-26',
    items: [
      ['Uang pas lebih jelas', 'Nominal awal saat bayar ditandai, dan bisa langsung diganti.'],
      ['Produk gratis', 'Harga Rp 0 harus dipilih dengan sengaja.'],
      ['Menu bawah dan animasi', 'Warna menu mengikuti tema, dan animasi pengaturan tidak lagi terlambat.'],
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-26',
    items: [
      ['KasirGW untuk Windows', 'Dengan tombol pintas dan printer struk Windows.'],
      ['Ubah jumlah di produk', 'Tambah dan kurangi langsung dari kartunya.'],
      ['Struk gambar', 'Bagikan, salin, atau simpan struk sebagai gambar.'],
      ['Menu dan animasi baru', 'Menu bawah baru dan gerakan di seluruh aplikasi.'],
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-26',
    items: [['Versi pertama', 'Kasir, produk, stok, kas, laporan, struk, dan cadangan untuk Android.']],
  },
]

const SEEN = 'kasir.versi'
export const hasNews = () => localStorage.getItem(SEEN) !== changelog[0].version
export const newsSeen = () => localStorage.setItem(SEEN, changelog[0].version)
