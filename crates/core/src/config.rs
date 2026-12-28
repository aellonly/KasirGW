use serde::{Deserialize, Serialize};

/// Semua pengaturan toko. Kolom baru cukup diberi nilai bawaan di `Default`,
/// data lama otomatis tetap terbaca.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Config {
    pub setup_done: bool,
    pub store_name: String,
    pub store_address: String,
    pub store_phone: String,

    pub tax_enabled: bool,
    pub tax_name: String,
    /// Persen dikali 100. 11% = 1100.
    pub tax_bp: i64,
    /// Harga jual sudah termasuk pajak.
    pub tax_inclusive: bool,
    pub service_bp: i64,
    /// Pembulatan pembayaran tunai: 0, 100, 500, atau 1000.
    pub rounding: i64,

    pub methods: Vec<Method>,
    pub cashiers: Vec<String>,

    pub receipt_header: String,
    pub receipt_footer: String,
    pub invoice_prefix: String,
    /// Nomor antrean harian di struk.
    pub queue_numbers: bool,

    /// Belanja sekian rupiah mendapat 1 poin, 0 jika poin tidak dipakai.
    pub points_per: i64,
    /// Nilai 1 poin saat ditukar, dalam rupiah.
    pub point_value: i64,

    pub printer: Printer,

    pub require_shift: bool,
    pub allow_negative_stock: bool,
    /// "light", "dark", atau "system".
    pub theme: String,
    /// Nama warna di `scripts/tema.mjs`.
    pub palette: String,
    /// Bunyi pendek saat produk masuk pesanan.
    pub sound: bool,
    /// Target penjualan per hari, 0 jika tidak dipakai.
    pub daily_target: i64,
    /// Urutan di layar kasir: "name", "sold", atau "price".
    pub product_sort: String,
    pub show_photos: bool,
    /// Bentuk daftar produk di layar kasir: "grid", "big", atau "list".
    pub product_view: String,
    /// Produk yang stoknya habis tidak ditampilkan di layar kasir.
    pub hide_empty: bool,
    /// Besar tampilan dalam persen: 90, 100, 110, atau 120.
    pub text_size: i64,
    /// Tanpa animasi.
    pub calm: bool,
    /// Layar tidak padam selama aplikasi terbuka.
    pub keep_awake: bool,
    /// Getar pendek saat produk masuk pesanan.
    pub vibrate: bool,

    /// Misalnya "Makan di tempat" dan "Bawa pulang". Kosong jika tidak dipakai.
    /// Yang pertama terpilih otomatis.
    pub order_types: Vec<String>,
    /// Catatan yang bisa dipilih sekali ketuk.
    pub quick_notes: Vec<String>,
    pub discounts: Vec<SavedDiscount>,
    pub require_customer: bool,
    pub require_cashier: bool,

    /// Pemilik terkunci lagi setelah sekian menit tidak dipakai.
    pub lock_minutes: i64,
    /// Kasir boleh membatalkan transaksi tanpa PIN.
    pub staff_void: bool,
    /// Diskon terbesar tanpa PIN, dalam persen dikali 100. 10000 berarti tanpa batas.
    pub staff_discount_bp: i64,

    pub receipt_cashier: bool,
    /// Jumlah potongan harga di bawah total.
    pub receipt_savings: bool,
}

/// Diskon yang disiapkan pemilik, jadi tidak terkena batas diskon kasir.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct SavedDiscount {
    pub name: String,
    /// "amount" atau "percent" (persen dikali 100).
    pub kind: String,
    pub value: i64,
    /// Belanja paling sedikit supaya diskonnya berlaku.
    pub min: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Method {
    pub id: String,
    pub name: String,
    /// "cash", "qris", "debt" (bon), atau "other".
    pub kind: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Printer {
    /// "none", "bluetooth" (Android), "windows", atau "network".
    pub kind: String,
    /// Alamat MAC Bluetooth, nama printer Windows, atau `ip:port`.
    pub address: String,
    pub name: String,
    /// Lebar kertas dalam mm: 58 atau 80.
    pub paper: i64,
    pub auto_print: bool,
    pub cut: bool,
    pub open_drawer: bool,
    /// Lembar struk saat cetak otomatis.
    pub copies: i64,
    /// Cetak juga daftar pesanan tanpa harga untuk dapur.
    pub kitchen: bool,
    pub large_total: bool,
}

impl Default for Printer {
    fn default() -> Self {
        Self {
            kind: "none".into(),
            address: String::new(),
            name: String::new(),
            paper: 58,
            auto_print: false,
            cut: false,
            open_drawer: false,
            copies: 1,
            kitchen: false,
            large_total: false,
        }
    }
}

impl Default for Config {
    fn default() -> Self {
        let m = |id: &str, name: &str, kind: &str, enabled| Method {
            id: id.into(),
            name: name.into(),
            kind: kind.into(),
            enabled,
        };
        Self {
            setup_done: false,
            store_name: String::new(),
            store_address: String::new(),
            store_phone: String::new(),
            tax_enabled: false,
            tax_name: "PPN".into(),
            tax_bp: 1100,
            tax_inclusive: false,
            service_bp: 0,
            rounding: 0,
            methods: vec![
                m("cash", "Tunai", "cash", true),
                m("qris", "QRIS", "qris", true),
                m("transfer", "Transfer bank", "other", true),
                m("card", "Kartu", "other", false),
                m("debt", "Bon", "debt", false),
            ],
            cashiers: vec![],
            receipt_header: String::new(),
            receipt_footer: "Terima kasih".into(),
            invoice_prefix: String::new(),
            queue_numbers: false,
            points_per: 0,
            point_value: 100,
            printer: Printer::default(),
            require_shift: false,
            allow_negative_stock: false,
            theme: "system".into(),
            palette: "kasir".into(),
            sound: false,
            daily_target: 0,
            product_sort: "name".into(),
            show_photos: true,
            product_view: "grid".into(),
            hide_empty: false,
            text_size: 100,
            calm: false,
            keep_awake: false,
            vibrate: false,
            order_types: vec![],
            quick_notes: vec![],
            discounts: vec![],
            require_customer: false,
            require_cashier: false,
            lock_minutes: 5,
            staff_void: false,
            staff_discount_bp: 10_000,
            receipt_cashier: true,
            receipt_savings: false,
        }
    }
}

impl Config {
    /// Merapikan masukan supaya nilai aneh tidak pernah sampai ke perhitungan.
    pub fn sanitize(mut self) -> Self {
        self.tax_bp = self.tax_bp.clamp(0, 10_000);
        self.service_bp = self.service_bp.clamp(0, 10_000);
        if ![0, 100, 500, 1000].contains(&self.rounding) {
            self.rounding = 0;
        }
        if ![58, 80].contains(&self.printer.paper) {
            self.printer.paper = 58;
        }
        self.store_name = self.store_name.trim().to_string();
        self.invoice_prefix = self
            .invoice_prefix
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .take(8)
            .collect();
        for list in [&mut self.cashiers, &mut self.order_types, &mut self.quick_notes] {
            let mut clean: Vec<String> = vec![];
            for v in list.iter().map(|v| v.trim()) {
                if !v.is_empty() && !clean.iter().any(|c| c == v) {
                    clean.push(v.to_string());
                }
            }
            *list = clean;
        }
        let mut names = std::collections::HashSet::new();
        self.discounts.retain_mut(|d| {
            d.name = d.name.trim().to_string();
            if d.kind != "percent" {
                d.kind = "amount".into();
            }
            d.value = d.value.clamp(0, if d.kind == "percent" { 10_000 } else { crate::pricing::MAX_MONEY });
            d.min = d.min.clamp(0, crate::pricing::MAX_MONEY);
            !d.name.is_empty() && d.value > 0 && names.insert(d.name.to_lowercase())
        });
        self.staff_discount_bp = self.staff_discount_bp.clamp(0, 10_000);
        if ![1, 5, 15, 30, 60].contains(&self.lock_minutes) {
            self.lock_minutes = 5;
        }
        if ![90, 100, 110, 120].contains(&self.text_size) {
            self.text_size = 100;
        }
        self.printer.copies = self.printer.copies.clamp(1, 3);
        self.methods.retain(|m| !m.name.trim().is_empty());
        // Tunai selalu ada, karena laci kas bergantung padanya.
        if !self.methods.iter().any(|m| m.kind == "cash") {
            self.methods.insert(0, Config::default().methods[0].clone());
        }
        // Data dari versi sebelum 1.3 belum punya bon.
        if !self.methods.iter().any(|m| m.kind == "debt") {
            self.methods.extend(Config::default().methods.into_iter().filter(|m| m.kind == "debt"));
        }
        self.points_per = self.points_per.clamp(0, 1_000_000_000);
        self.point_value = self.point_value.clamp(0, 1_000_000);
        self.daily_target = self.daily_target.clamp(0, crate::pricing::MAX_MONEY);
        if !self.methods.iter().any(|m| m.enabled && m.kind != "debt") {
            self.methods.iter_mut().filter(|m| m.kind == "cash").for_each(|m| m.enabled = true);
        }
        self
    }

    pub fn cash_name(&self) -> &str {
        self.methods.iter().find(|m| m.kind == "cash").map_or("Tunai", |m| &m.name)
    }

    pub fn columns(&self) -> usize {
        if self.printer.paper == 80 { 48 } else { 32 }
    }
}
