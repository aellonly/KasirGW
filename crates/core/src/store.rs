use crate::config::Config;
use crate::error::{fail, Error, Result};
use argon2::password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::{DateTime, FixedOffset, Timelike, Utc};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::path::Path;
use std::time::{Duration, Instant};

/// Penanda di kepala berkas SQLite ("KASR"), dipakai mengenali berkas cadangan.
const APP_ID: i64 = 0x4B41_5352;
const SCHEMA: i64 = 4;
/// Folder cadangan otomatis, di sebelah database.
pub const BACKUP_DIR: &str = "cadangan";

pub struct Store {
    pub(crate) db: Connection,
    config: Config,
    pub(crate) tz_min: i32,
    /// Saat terakhir pemilik aktif. Dua jam dipakai: `Instant` berhenti ketika HP tidur,
    /// sedangkan jam biasa bisa dimundurkan orang.
    owner_seen: Option<(Instant, i64)>,
    pin_fails: u32,
    pin_wait: Option<Instant>,
}

impl Store {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref();
        let db = Connection::open(path)?;
        keep_old_version(&db, path);
        Self::init(db)
    }

    pub fn memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    pub(crate) fn init(db: Connection) -> Result<Self> {
        // synchronous=FULL: transaksi yang sudah tercatat tidak hilang saat baterai habis.
        db.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
             PRAGMA temp_store=MEMORY; PRAGMA cache_size=-8000;",
        )?;
        db.set_prepared_statement_cache_capacity(64);
        migrate(&db)?;
        let mut s = Self {
            db,
            config: Config::default(),
            tz_min: 0,
            owner_seen: None,
            pin_fails: 0,
            pin_wait: None,
        };
        s.reload_config()?;
        // Membuka ulang aplikasi tidak menghapus hitungan salah PIN.
        s.pin_fails = s.setting("pin_fails")?.and_then(|v| v.parse().ok()).unwrap_or(0);
        s.pin_wait = pin_delay(s.pin_fails).map(|d| Instant::now() + d);
        Ok(s)
    }

    // ---- waktu

    pub fn set_timezone(&mut self, tz_min: i32) {
        self.tz_min = tz_min.clamp(-14 * 60, 14 * 60);
    }

    pub(crate) fn now(&self) -> i64 {
        Utc::now().timestamp_millis()
    }

    pub(crate) fn local(&self, ms: i64) -> DateTime<FixedOffset> {
        let tz = FixedOffset::east_opt(self.tz_min * 60).expect("zona waktu sudah dibatasi");
        DateTime::from_timestamp_millis(ms).unwrap_or_default().with_timezone(&tz)
    }

    pub(crate) fn day_hour(&self, ms: i64) -> (String, u32) {
        let t = self.local(ms);
        (t.format("%Y-%m-%d").to_string(), t.hour())
    }

    // ---- pengaturan

    pub fn config(&self) -> &Config {
        &self.config
    }

    fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .db
            .prepare_cached("SELECT value FROM settings WHERE key=?")?
            .query_row([key], |r| r.get(0))
            .optional()?)
    }

    fn put_setting(&self, key: &str, value: Option<&str>) -> Result<()> {
        match value {
            Some(v) => self.db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", [key, v])?,
            None => self.db.execute("DELETE FROM settings WHERE key=?", [key])?,
        };
        Ok(())
    }

    fn reload_config(&mut self) -> Result<()> {
        self.config = match self.setting("config")? {
            Some(j) => serde_json::from_str::<Config>(&j)?.sanitize(),
            None => Config::default(),
        };
        Ok(())
    }

    pub fn save_config(&mut self, config: Config) -> Result<Config> {
        let config = config.sanitize();
        if config.store_name.is_empty() {
            return fail("Nama usaha belum diisi");
        }
        self.put_setting("config", Some(&serde_json::to_string(&config)?))?;
        self.config = config.clone();
        Ok(config)
    }

    // ---- PIN pemilik

    pub fn has_pin(&self) -> Result<bool> {
        Ok(self.setting("pin")?.is_some())
    }

    pub fn is_owner(&self) -> Result<bool> {
        let idle = Duration::from_secs(self.config.lock_minutes as u64 * 60);
        Ok(!self.has_pin()? || self.owner_seen.is_some_and(|(t, at)| {
            t.elapsed() < idle && (0..idle.as_millis() as i64).contains(&(self.now() - at))
        }))
    }

    /// Memastikan pemilik, sekaligus memperpanjang waktu bukanya.
    pub fn require_owner(&mut self) -> Result<()> {
        if !self.is_owner()? {
            return Err(Error::Locked);
        }
        self.touch_owner();
        Ok(())
    }

    fn touch_owner(&mut self) {
        self.owner_seen = Some((Instant::now(), self.now()));
    }

    #[cfg(test)]
    pub(crate) fn age_owner(&mut self, ms: i64) {
        if let Some((_, at)) = &mut self.owner_seen {
            *at -= ms;
        }
    }

    pub fn set_pin(&mut self, pin: Option<String>) -> Result<()> {
        let Some(pin) = pin else {
            return self.put_setting("pin", None);
        };
        if !(4..=8).contains(&pin.len()) || !pin.bytes().all(|b| b.is_ascii_digit()) {
            return fail("PIN harus 4 sampai 8 angka");
        }
        let hash = Argon2::default()
            .hash_password(pin.as_bytes(), &SaltString::generate(&mut OsRng))
            .map_err(|e| Error::User(e.to_string()))?
            .to_string();
        self.put_setting("pin", Some(&hash))?;
        self.touch_owner();
        Ok(())
    }

    pub fn unlock(&mut self, pin: &str) -> Result<()> {
        if let Some(t) = self.pin_wait {
            let left = t.saturating_duration_since(Instant::now()).as_secs();
            if left > 0 {
                return fail(format!("Terlalu banyak percobaan. Coba lagi dalam {left} detik"));
            }
        }
        if let Some(hash) = self.setting("pin")? {
            let ok = PasswordHash::new(&hash)
                .is_ok_and(|h| Argon2::default().verify_password(pin.as_bytes(), &h).is_ok());
            if !ok {
                self.pin_fails += 1;
                self.put_setting("pin_fails", Some(&self.pin_fails.to_string()))?;
                self.pin_wait = pin_delay(self.pin_fails).map(|d| Instant::now() + d);
                return fail("PIN salah");
            }
        }
        if self.pin_fails > 0 {
            self.pin_fails = 0;
            self.put_setting("pin_fails", None)?;
        }
        self.pin_wait = None;
        self.touch_owner();
        Ok(())
    }

    pub fn lock(&mut self) {
        self.owner_seen = None;
    }

    // ---- gambar (foto produk dan QRIS)

    pub fn asset(&self, key: &str) -> Result<Option<Vec<u8>>> {
        Ok(self
            .db
            .prepare_cached("SELECT data FROM assets WHERE key=?")?
            .query_row([key], |r| r.get(0))
            .optional()?)
    }

    pub fn asset_version(&self, key: &str) -> Result<i64> {
        Ok(self.setting(&format!("ver:{key}"))?.and_then(|v| v.parse().ok()).unwrap_or(0))
    }

    /// `data` adalah base64, atau kosong untuk menghapus. Hasilnya versi baru (0 = tidak ada).
    pub fn set_asset(&self, key: &str, data: Option<String>) -> Result<i64> {
        if !matches!(key, "qris" | "logo") {
            return fail("Gambar tidak dikenal");
        }
        let ver = if data.is_some() { self.now() } else { 0 };
        self.write_asset(key, data)?;
        self.put_setting(&format!("ver:{key}"), Some(&ver.to_string()))?;
        Ok(ver)
    }

    pub(crate) fn write_asset(&self, key: &str, data: Option<String>) -> Result<()> {
        match data {
            Some(b64) => {
                let bytes = B64.decode(b64).map_err(|_| Error::User("Gambar rusak".into()))?;
                if bytes.len() > 2_000_000 {
                    return fail("Gambar terlalu besar");
                }
                self.db.execute("INSERT OR REPLACE INTO assets VALUES (?,?)", params![key, bytes])?;
            }
            None => {
                self.db.execute("DELETE FROM assets WHERE key=?", [key])?;
            }
        }
        Ok(())
    }

    // ---- cadangan

    pub fn backup_to(&self, path: &Path) -> Result<()> {
        let _ = std::fs::remove_file(path);
        self.db.execute("VACUUM INTO ?", [path.to_string_lossy()])?;
        Ok(())
    }

    /// Mengganti seluruh isi dengan cadangan. Berkas diperiksa penuh sebelum data lama disentuh.
    pub fn restore_from(&mut self, path: &Path) -> Result<()> {
        let bad = || Error::User("Berkas ini bukan cadangan KasirGW yang utuh".into());
        let src = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| bad())?;
        let id: i64 = src.query_row("PRAGMA application_id", [], |r| r.get(0)).map_err(|_| bad())?;
        let check: String = src.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(|_| bad())?;
        if id != APP_ID || check != "ok" {
            return Err(bad());
        }
        let ver: i64 = src.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if ver > SCHEMA {
            return fail("Cadangan dibuat oleh versi aplikasi yang lebih baru. Perbarui aplikasi dulu");
        }
        rusqlite::backup::Backup::new(&src, &mut self.db)?.run_to_completion(256, Duration::ZERO, None)?;
        migrate(&self.db)?;
        self.owner_seen = None;
        self.reload_config()
    }

    pub fn reset(&mut self) -> Result<()> {
        let tx = self.db.transaction()?;
        tx.execute_batch(
            "DELETE FROM sale_items; DELETE FROM sales; DELETE FROM cash_moves; DELETE FROM shifts;
             DELETE FROM held; DELETE FROM expenses; DELETE FROM debt_payments; DELETE FROM customers; DELETE FROM stock_moves; DELETE FROM products; DELETE FROM categories;
             DELETE FROM assets; DELETE FROM settings;",
        )?;
        tx.commit()?;
        self.reload_config()
    }
}

/// Setiap 5 kali salah PIN harus menunggu: 30 detik, lalu dua kali lipat, paling lama 16 menit.
fn pin_delay(fails: u32) -> Option<Duration> {
    (fails > 0 && fails.is_multiple_of(5)).then(|| Duration::from_secs(30 << (fails / 5 - 1).min(5)))
}

/// Menyimpan salinan sebelum susunan data dinaikkan. Gagal menyalin tidak menghalangi aplikasi dibuka.
fn keep_old_version(db: &Connection, path: &Path) {
    let ver: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);
    let Some(dir) = path.parent().map(|d| d.join(BACKUP_DIR)).filter(|_| (1..SCHEMA).contains(&ver)) else { return };
    let to = dir.join(format!("sebelum-pembaruan-{ver}.kasir"));
    if !to.exists() && std::fs::create_dir_all(&dir).is_ok() {
        let _ = db.execute("VACUUM INTO ?", [to.to_string_lossy()]);
    }
}

fn migrate(db: &Connection) -> Result<()> {
    let ver: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    // Versi lama tidak boleh menulis ke susunan data yang tidak dikenalnya.
    if ver > SCHEMA {
        return fail("Data ini dibuat oleh KasirGW yang lebih baru. Perbarui aplikasi dulu");
    }
    if ver < 1 {
        db.execute_batch(&format!(
            "BEGIN; {} PRAGMA application_id={APP_ID}; PRAGMA user_version=1; COMMIT;",
            include_str!("schema.sql")
        ))?;
    }
    // 1.3.0: bon pelanggan dan pengeluaran.
    if ver < 2 {
        db.execute_batch(
            "BEGIN;
             CREATE TABLE debt_payments (
               id INTEGER PRIMARY KEY,
               customer TEXT NOT NULL COLLATE NOCASE,
               amount INTEGER NOT NULL,
               method TEXT NOT NULL,
               drawer INTEGER NOT NULL,          -- 1: uangnya masuk laci kas
               day TEXT NOT NULL,
               at INTEGER NOT NULL
             );
             CREATE INDEX debt_payments_customer ON debt_payments(customer);
             CREATE INDEX debt_payments_day ON debt_payments(day);
             CREATE INDEX sales_debt ON sales(customer COLLATE NOCASE) WHERE method_kind='debt';
             CREATE TABLE expenses (
               id INTEGER PRIMARY KEY,
               day TEXT NOT NULL,
               amount INTEGER NOT NULL,
               category TEXT NOT NULL,
               note TEXT NOT NULL,
               drawer INTEGER NOT NULL,          -- 1: diambil dari laci kas
               at INTEGER NOT NULL
             );
             CREATE INDEX expenses_day ON expenses(day);
             PRAGMA user_version=2; COMMIT;",
        )?;
    }
    // 2.0.0: varian, grosir, promo, bayar campur, pelanggan, poin, dan antrean.
    if ver < 3 {
        db.execute_batch(
            "BEGIN;
             ALTER TABLE products ADD COLUMN options TEXT NOT NULL DEFAULT '[]';
             ALTER TABLE products ADD COLUMN tiers TEXT NOT NULL DEFAULT '[]';
             ALTER TABLE products ADD COLUMN promo_price INTEGER;
             ALTER TABLE products ADD COLUMN promo_from TEXT;
             ALTER TABLE products ADD COLUMN promo_to TEXT;
             ALTER TABLE sales ADD COLUMN split_cash INTEGER NOT NULL DEFAULT 0;   -- bagian tunai dari pembayaran nontunai
             ALTER TABLE sales ADD COLUMN points_earned INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE sales ADD COLUMN points_used INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE sales ADD COLUMN points_value INTEGER NOT NULL DEFAULT 0; -- rupiah, sudah termasuk di discount
             ALTER TABLE sales ADD COLUMN queue INTEGER NOT NULL DEFAULT 0;        -- 0: tanpa nomor antrean
             ALTER TABLE sale_items ADD COLUMN choices TEXT NOT NULL DEFAULT '[]';
             CREATE INDEX sales_customer ON sales(customer COLLATE NOCASE) WHERE customer<>'';
             CREATE TABLE customers (
               id INTEGER PRIMARY KEY,
               name TEXT NOT NULL COLLATE NOCASE UNIQUE,
               phone TEXT NOT NULL,
               note TEXT NOT NULL
             );
             PRAGMA user_version=3; COMMIT;",
        )?;
    }
    // 2.1.0: jenis pesanan, diskon tersimpan, produk tersembunyi, dan kedaluwarsa.
    if ver < 4 {
        db.execute_batch(
            "BEGIN;
             ALTER TABLE products ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE products ADD COLUMN expires TEXT;
             ALTER TABLE sales ADD COLUMN order_type TEXT NOT NULL DEFAULT '';
             ALTER TABLE sales ADD COLUMN discount_name TEXT NOT NULL DEFAULT '';
             PRAGMA user_version=4; COMMIT;",
        )?;
    }
    Ok(())
}
