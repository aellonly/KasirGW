use crate::error::{fail, Error, Result};
use crate::options::{clean_groups, clean_tiers, OptionGroup, Promo, Tier};
use crate::pricing::MAX_MONEY;
use crate::store::Store;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Serialize)]
pub struct Product {
    pub id: i64,
    pub name: String,
    pub price: i64,
    /// Hanya terlihat oleh pemilik.
    pub cost: Option<i64>,
    pub category_id: Option<i64>,
    pub barcode: Option<String>,
    pub unit: String,
    pub stock: Option<i64>,
    pub min_stock: i64,
    pub favorite: bool,
    pub photo_ver: i64,
    pub options: Vec<OptionGroup>,
    pub tiers: Vec<Tier>,
    pub promo: Promo,
    /// Harga hari ini, setelah promo.
    pub now_price: i64,
    /// Tidak tampil di layar kasir.
    pub hidden: bool,
    /// Tanggal kedaluwarsa, YYYY-MM-DD.
    pub expires: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct ProductInput {
    pub id: Option<i64>,
    pub name: String,
    pub price: i64,
    pub cost: i64,
    pub category_id: Option<i64>,
    pub barcode: Option<String>,
    pub unit: String,
    pub stock: Option<i64>,
    pub min_stock: i64,
    pub favorite: bool,
    pub remove_photo: bool,
    /// Kosong berarti tidak diubah, misalnya saat impor CSV.
    pub options: Option<Vec<OptionGroup>>,
    pub tiers: Option<Vec<Tier>>,
    pub promo: Option<Promo>,
    pub hidden: Option<bool>,
    /// Teks kosong menghapus tanggalnya.
    pub expires: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Category {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct Catalog {
    pub products: Vec<Product>,
    pub categories: Vec<Category>,
}

#[derive(Debug, Serialize)]
pub struct StockMove {
    pub delta: i64,
    pub after: i64,
    pub reason: String,
    pub at: i64,
}

#[derive(Debug, Default, Serialize, PartialEq)]
pub struct ImportResult {
    pub added: i64,
    pub updated: i64,
    /// Baris yang dilewati beserta alasannya.
    pub skipped: Vec<String>,
}

/// Mengubah stok dan mencatat alasannya. Produk tanpa hitungan stok dilewati.
pub(crate) fn move_stock(db: &Connection, id: i64, delta: i64, reason: &str, at: i64) -> Result<Option<i64>> {
    let after: Option<i64> = db
        .prepare_cached("UPDATE products SET stock=stock+? WHERE id=? AND stock IS NOT NULL RETURNING stock")?
        .query_row([delta, id], |r| r.get(0))
        .optional()?;
    if let Some(after) = after {
        db.prepare_cached("INSERT INTO stock_moves(product_id,delta,after,reason,at) VALUES (?,?,?,?,?)")?
            .execute(params![id, delta, after, reason, at])?;
    }
    Ok(after)
}

fn category_id(db: &Connection, name: &str) -> Result<Option<i64>> {
    let name = name.trim();
    if name.is_empty() {
        return Ok(None);
    }
    db.execute("INSERT OR IGNORE INTO categories(name) VALUES (?)", [name])?;
    Ok(Some(db.query_row("SELECT id FROM categories WHERE name=?", [name], |r| r.get(0))?))
}

fn upsert(db: &Connection, p: &ProductInput, at: i64) -> Result<i64> {
    let name = p.name.trim();
    if name.is_empty() {
        return fail("Nama produk belum diisi");
    }
    if !(0..=1_000_000_000).contains(&p.price) || !(0..=1_000_000_000).contains(&p.cost) {
        return fail(format!("Harga {name} tidak wajar"));
    }
    if p.stock.is_some_and(|s| s.abs() > MAX_MONEY) {
        return fail(format!("Stok {name} tidak wajar"));
    }
    let barcode = p.barcode.as_deref().map(str::trim).filter(|b| !b.is_empty());
    if let Some(b) = barcode {
        let other: Option<String> = db
            .query_row(
                "SELECT name FROM products WHERE barcode=? AND deleted=0 AND id<>?",
                params![b, p.id.unwrap_or(0)],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(other) = other {
            return fail(format!("Barcode {b} sudah dipakai {other}"));
        }
    }
    let old: Option<Option<i64>> = match p.id {
        Some(id) => Some(
            db.query_row("SELECT stock FROM products WHERE id=? AND deleted=0", [id], |r| r.get(0))
                .optional()?
                .ok_or_else(|| Error::User("Produk sudah dihapus".into()))?,
        ),
        None => None,
    };
    let id = match p.id {
        Some(id) => {
            db.execute(
                "UPDATE products SET name=?,price=?,cost=?,category_id=?,barcode=?,unit=?,stock=?,min_stock=?,favorite=? WHERE id=?",
                params![name, p.price, p.cost, p.category_id, barcode, p.unit.trim(), p.stock, p.min_stock.max(0), p.favorite, id],
            )?;
            id
        }
        None => {
            db.execute(
                "INSERT INTO products(name,price,cost,category_id,barcode,unit,stock,min_stock,favorite) VALUES (?,?,?,?,?,?,?,?,?)",
                params![name, p.price, p.cost, p.category_id, barcode, p.unit.trim(), p.stock, p.min_stock.max(0), p.favorite],
            )?;
            db.last_insert_rowid()
        }
    };
    if let Some(v) = p.options.clone() {
        db.execute("UPDATE products SET options=? WHERE id=?", params![serde_json::to_string(&clean_groups(v)?)?, id])?;
    }
    if let Some(v) = p.tiers.clone() {
        db.execute("UPDATE products SET tiers=? WHERE id=?", params![serde_json::to_string(&clean_tiers(v)?)?, id])?;
    }
    if let Some(v) = p.promo.clone() {
        let v = v.clean()?;
        db.execute("UPDATE products SET promo_price=?,promo_from=?,promo_to=? WHERE id=?", params![v.price, v.from, v.to, id])?;
    }
    if let Some(v) = p.hidden {
        db.execute("UPDATE products SET hidden=? WHERE id=?", params![v, id])?;
    }
    if let Some(v) = p.expires.as_deref().map(str::trim) {
        if !v.is_empty() && (v.len() != 10 || chrono::NaiveDate::parse_from_str(v, "%Y-%m-%d").is_err()) {
            return fail("Tanggal kedaluwarsa belum benar");
        }
        db.execute("UPDATE products SET expires=NULLIF(?,'') WHERE id=?", params![v, id])?;
    }
    if let Some(new) = p.stock {
        let before = old.flatten();
        let delta = new - before.unwrap_or(0);
        if delta != 0 {
            let reason = if before.is_some() { "Diubah di produk" } else { "Stok awal" };
            db.execute(
                "INSERT INTO stock_moves(product_id,delta,after,reason,at) VALUES (?,?,?,?,?)",
                params![id, delta, new, reason, at],
            )?;
        }
    }
    Ok(id)
}

impl Store {
    pub fn catalog(&self) -> Result<Catalog> {
        let owner = self.is_owner()?;
        // Hari ini tidak ikut dihitung, supaya letak produk tidak berpindah saat sedang berjualan.
        let now = self.now();
        let (from, today) = (self.day_hour(now - 30 * 86_400_000).0, self.day_hour(now).0);
        let (join, order) = match self.config().product_sort.as_str() {
            "sold" => ("LEFT JOIN sold ON sold.product_id=p.id", "sold.sum DESC NULLS LAST,"),
            "price" => ("", "price,"),
            _ => ("", ""),
        };
        let products = self
            .db
            .prepare_cached(&format!(
                "WITH sold AS MATERIALIZED (SELECT i.product_id, SUM(i.qty) sum FROM sales s JOIN sale_items i ON i.sale_id=s.id
                   WHERE s.void_at IS NULL AND s.day>=?1 AND s.day<?2 GROUP BY i.product_id)
                 SELECT id,name,price,cost,category_id,barcode,unit,stock,min_stock,favorite,photo_ver,
                   options,tiers,promo_price,promo_from,promo_to,hidden,expires
                 FROM products p {join} WHERE deleted=0 ORDER BY favorite DESC, {order} name COLLATE NOCASE",
            ))?
            .query_map([&from, &today], |r| {
                let price: i64 = r.get(2)?;
                let promo = Promo { price: r.get(13)?, from: r.get(14)?, to: r.get(15)? };
                Ok(Product {
                    // Ditulis oleh `upsert`, jadi isinya selalu bisa dibaca.
                    options: serde_json::from_str(&r.get::<_, String>(11)?).unwrap_or_default(),
                    tiers: serde_json::from_str(&r.get::<_, String>(12)?).unwrap_or_default(),
                    now_price: promo.active(&today).map_or(price, |p| p.min(price)),
                    promo,
                    id: r.get(0)?,
                    name: r.get(1)?,
                    price,
                    cost: if owner { Some(r.get(3)?) } else { None },
                    category_id: r.get(4)?,
                    barcode: r.get(5)?,
                    unit: r.get(6)?,
                    stock: r.get(7)?,
                    min_stock: r.get(8)?,
                    favorite: r.get(9)?,
                    photo_ver: r.get(10)?,
                    hidden: r.get(16)?,
                    expires: r.get(17)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let categories = self
            .db
            .prepare_cached("SELECT id,name FROM categories ORDER BY name")?
            .query_map([], |r| Ok(Category { id: r.get(0)?, name: r.get(1)? }))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Catalog { products, categories })
    }

    pub fn save_product(&mut self, p: ProductInput, photo: Option<String>) -> Result<i64> {
        let at = self.now();
        self.db.execute_batch("BEGIN IMMEDIATE")?;
        let done = (|| {
            let id = upsert(&self.db, &p, at)?;
            if photo.is_some() || p.remove_photo {
                let ver = if photo.is_some() { at } else { 0 };
                self.write_asset(&format!("p{id}"), photo)?;
                self.db.execute("UPDATE products SET photo_ver=? WHERE id=?", [ver, id])?;
            }
            Ok(id)
        })();
        self.db.execute_batch(if done.is_ok() { "COMMIT" } else { "ROLLBACK" })?;
        done
    }

    /// Produk disembunyikan, bukan dibuang, supaya riwayat stoknya tetap utuh.
    pub fn delete_product(&mut self, id: i64) -> Result<()> {
        self.db.execute("UPDATE products SET deleted=1, photo_ver=0 WHERE id=?", [id])?;
        self.write_asset(&format!("p{id}"), None)
    }

    pub fn adjust_stock(&mut self, id: i64, delta: i64, reason: &str) -> Result<i64> {
        if delta == 0 || delta.abs() > 10_000_000 {
            return fail("Jumlah stok belum benar");
        }
        let at = self.now();
        let tx = self.db.transaction()?;
        let after = move_stock(&tx, id, delta, reason.trim(), at)?;
        let Some(after) = after else {
            return fail("Produk ini tidak menghitung stok");
        };
        if after < 0 && delta < 0 {
            return fail("Stok tidak boleh kurang dari nol");
        }
        tx.commit()?;
        Ok(after)
    }

    pub fn stock_history(&self, id: i64) -> Result<Vec<StockMove>> {
        Ok(self
            .db
            .prepare_cached("SELECT delta,after,reason,at FROM stock_moves WHERE product_id=? ORDER BY id DESC LIMIT 50")?
            .query_map([id], |r| {
                Ok(StockMove { delta: r.get(0)?, after: r.get(1)?, reason: r.get(2)?, at: r.get(3)? })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn save_category(&mut self, id: Option<i64>, name: &str) -> Result<i64> {
        let name = name.trim();
        if name.is_empty() {
            return fail("Nama kategori belum diisi");
        }
        let taken: Option<i64> = self
            .db
            .query_row("SELECT id FROM categories WHERE name=?", [name], |r| r.get(0))
            .optional()?;
        if taken.is_some() && taken != id {
            return fail(format!("Kategori {name} sudah ada"));
        }
        Ok(match id {
            Some(id) => {
                self.db.execute("UPDATE categories SET name=? WHERE id=?", params![name, id])?;
                id
            }
            None => {
                self.db.execute("INSERT INTO categories(name) VALUES (?)", [name])?;
                self.db.last_insert_rowid()
            }
        })
    }

    pub fn delete_category(&mut self, id: i64) -> Result<()> {
        self.db.execute("DELETE FROM categories WHERE id=?", [id])?;
        Ok(())
    }

    /// Impor CSV: nama, harga, modal, kategori, barcode, stok, satuan. Urutan kolom bebas,
    /// pemisah koma atau titik koma. Produk dengan barcode atau nama yang sama diperbarui.
    pub fn import_products(&mut self, text: &str) -> Result<ImportResult> {
        let text = text.trim_start_matches('\u{feff}');
        let head = text.lines().next().unwrap_or("");
        let delimiter = (*b";\t,")
            .into_iter()
            .max_by_key(|d| head.bytes().filter(|b| b == d).count())
            .unwrap_or(b',');
        let mut rd = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .flexible(true)
            .trim(csv::Trim::All)
            .from_reader(text.as_bytes());
        let cols: HashMap<String, usize> =
            rd.headers()?.iter().enumerate().map(|(i, h)| (h.to_lowercase(), i)).collect();
        if !cols.contains_key("nama") || !cols.contains_key("harga") {
            return fail("Baris pertama harus berisi judul kolom, minimal \"nama\" dan \"harga\"");
        }
        let at = self.now();
        let mut out = ImportResult::default();
        let tx = self.db.transaction()?;
        for (i, rec) in rd.records().enumerate() {
            let rec = rec?;
            let line = i + 2;
            let get = |k: &str| cols.get(k).and_then(|&c| rec.get(c)).unwrap_or("");
            let name = csv_plain(get("nama"));
            if name.is_empty() {
                continue;
            }
            let Some(price) = parse_money(get("harga")) else {
                out.skipped.push(format!("Baris {line}: harga {name} tidak terbaca"));
                continue;
            };
            let barcode = Some(csv_plain(get("barcode")).to_string()).filter(|b| !b.is_empty());
            // Excel mengubah barcode panjang menjadi 8,99E+12, dan angka aslinya sudah hilang.
            if barcode.as_deref().is_some_and(|b| b.to_uppercase().contains("E+") && b.starts_with(|c: char| c.is_ascii_digit())) {
                out.skipped.push(format!("Baris {line}: barcode {name} diubah Excel. Jadikan kolom barcode sebagai teks"));
                continue;
            }
            #[allow(clippy::type_complexity)]
            let found: Option<(i64, i64, Option<i64>, Option<String>, String, Option<i64>, i64, bool)> = tx
                .query_row(
                    "SELECT id,cost,category_id,barcode,unit,stock,min_stock,favorite FROM products
                     WHERE deleted=0 AND (barcode=?1 OR (name=?2 COLLATE NOCASE AND (?1 IS NULL OR barcode IS NULL)))
                     ORDER BY barcode=?1 DESC LIMIT 1",
                    params![barcode, name],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
                )
                .optional()?;
            // Kolom kosong tidak menimpa data yang sudah ada.
            let mut p = ProductInput { name: name.into(), price, ..Default::default() };
            if let Some((id, cost, cat, bc, unit, stock, min, fav)) = found {
                p = ProductInput {
                    id: Some(id), cost, category_id: cat, barcode: bc, unit, stock,
                    min_stock: min, favorite: fav, ..p
                };
            }
            if barcode.is_some() {
                p.barcode = barcode;
            }
            if let Some(v) = parse_money(get("modal")) {
                p.cost = v;
            }
            let stock = get("stok");
            if !stock.is_empty() {
                let Some(v) = parse_whole(stock) else {
                    out.skipped.push(format!("Baris {line}: stok {name} tidak terbaca"));
                    continue;
                };
                p.stock = Some(v);
            }
            if !get("satuan").is_empty() {
                p.unit = csv_plain(get("satuan")).into();
            }
            if let Some(c) = category_id(&tx, csv_plain(get("kategori")))? {
                p.category_id = Some(c);
            }
            match upsert(&tx, &p, at) {
                Ok(_) if p.id.is_some() => out.updated += 1,
                Ok(_) => out.added += 1,
                Err(Error::User(m)) => out.skipped.push(format!("Baris {line}: {m}")),
                Err(e) => return Err(e),
            }
        }
        tx.commit()?;
        Ok(out)
    }

    pub fn export_products(&self) -> Result<String> {
        let mut w = csv::Writer::from_writer(vec![]);
        w.write_record(["nama", "harga", "modal", "kategori", "barcode", "stok", "satuan"])?;
        let c = self.catalog()?;
        let cats: HashMap<i64, &str> = c.categories.iter().map(|c| (c.id, c.name.as_str())).collect();
        for p in &c.products {
            w.write_record([
                csv_safe(&p.name),
                p.price.to_string(),
                p.cost.unwrap_or(0).to_string(),
                csv_safe(p.category_id.and_then(|i| cats.get(&i).copied()).unwrap_or("")),
                csv_safe(p.barcode.as_deref().unwrap_or("")),
                p.stock.map(|s| s.to_string()).unwrap_or_default(),
                csv_safe(&p.unit),
            ])?;
        }
        finish(w)
    }

    /// Produk percobaan yang jelas ditandai sebagai contoh.
    pub fn sample_products(&mut self) -> Result<ImportResult> {
        self.import_products(include_str!("sample.csv"))
    }
}

/// Menerima "15000", "15.000", "Rp 15.000", dan "15.000,00".
fn parse_money(s: &str) -> Option<i64> {
    let s = s.trim().trim_start_matches("Rp").trim_start_matches("rp").trim_start_matches('.').trim();
    let whole = match s.rfind([',', '.']) {
        Some(i) if s.len() - i - 1 <= 2 => &s[..i],
        _ => s,
    };
    let digits: String = whole.chars().filter(|c| !matches!(c, '.' | ',' | ' ')).collect();
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// Stok: bilangan bulat, boleh minus, boleh bertitik ribuan ("1.000").
fn parse_whole(s: &str) -> Option<i64> {
    match s.strip_prefix('-') {
        Some(rest) => parse_money(rest).map(|v| -v),
        None => parse_money(s),
    }
}

/// Kebalikan `csv_safe`, supaya hasil ekspor bisa diimpor lagi tanpa berubah.
fn csv_plain(s: &str) -> &str {
    match s.strip_prefix('\'') {
        Some(rest) if rest.starts_with(['=', '+', '-', '@']) => rest,
        _ => s,
    }
}

/// Mencegah isi sel dijalankan sebagai rumus saat dibuka di Excel atau Sheets.
pub(crate) fn csv_safe(s: &str) -> String {
    if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{s}")
    } else {
        s.to_string()
    }
}

pub(crate) fn finish(w: csv::Writer<Vec<u8>>) -> Result<String> {
    let bytes = w.into_inner().map_err(|e| Error::Io(e.into_error()))?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::parse_money;
    #[test]
    fn money_formats() {
        for (s, v) in [("15000", 15_000), ("15.000", 15_000), ("Rp 1.250.000", 1_250_000), ("15.000,00", 15_000), ("Rp. 500", 500)] {
            assert_eq!(parse_money(s), Some(v), "{s}");
        }
        assert_eq!(parse_money("gratis"), None);
        assert_eq!(parse_money(""), None);
    }
}
