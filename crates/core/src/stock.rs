//! Pekerjaan stok dan harga untuk banyak produk sekaligus.

use crate::error::{fail, Error, Result};
use crate::products::move_stock;
use crate::store::Store;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

const MAX_COUNT: i64 = 10_000_000;

#[derive(Debug, Deserialize)]
pub struct StockIn {
    pub id: i64,
    pub qty: i64,
    /// Harga beli satuan. Kosong berarti modal tidak diubah.
    pub cost: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct Counted {
    pub id: i64,
    pub counted: i64,
}

#[derive(Debug, Serialize)]
pub struct PriceChange {
    pub name: String,
    pub old: i64,
    pub new: i64,
}

impl Store {
    /// Barang masuk. Modal produk menjadi rata-rata dari stok lama dan stok baru.
    pub fn stock_in(&mut self, items: &[StockIn], note: &str) -> Result<i64> {
        if items.is_empty() {
            return fail("Belum ada barang yang diisi");
        }
        let reason = if note.trim().is_empty() { "Barang masuk" } else { note.trim() };
        let at = self.now();
        let tx = self.db.transaction()?;
        for i in items {
            let (name, stock, cost): (String, Option<i64>, i64) = tx
                .prepare_cached("SELECT name,stock,cost FROM products WHERE id=? AND deleted=0")?
                .query_row([i.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .optional()?
                .ok_or_else(|| Error::User("Ada produk yang sudah dihapus".into()))?;
            let Some(stock) = stock else { return fail(format!("{name} tidak menghitung stok")) };
            if !(1..=MAX_COUNT).contains(&i.qty) {
                return fail(format!("Jumlah {name} belum benar"));
            }
            if let Some(new) = i.cost {
                if !(0..=1_000_000_000).contains(&new) {
                    return fail(format!("Harga beli {name} tidak wajar"));
                }
                let have = stock.max(0);
                let avg = if cost == 0 { new } else { (have * cost + i.qty * new + (have + i.qty) / 2) / (have + i.qty) };
                tx.execute("UPDATE products SET cost=? WHERE id=?", [avg, i.id])?;
            }
            move_stock(&tx, i.id, i.qty, reason, at)?;
        }
        tx.commit()?;
        Ok(items.len() as i64)
    }

    /// Stok opname: stok disamakan dengan hasil hitungan. Hasilnya jumlah produk yang berselisih.
    pub fn stock_count(&mut self, items: &[Counted]) -> Result<i64> {
        let at = self.now();
        let tx = self.db.transaction()?;
        let mut changed = 0;
        for i in items {
            if !(0..=MAX_COUNT).contains(&i.counted) {
                return fail("Ada hasil hitungan yang tidak wajar");
            }
            let stock: Option<i64> = tx
                .query_row("SELECT stock FROM products WHERE id=? AND deleted=0", [i.id], |r| r.get(0))
                .optional()?
                .flatten();
            let Some(stock) = stock else { return fail("Ada produk yang tidak menghitung stok") };
            if stock != i.counted {
                move_stock(&tx, i.id, i.counted - stock, "Stok opname", at)?;
                changed += 1;
            }
        }
        tx.commit()?;
        Ok(changed)
    }

    /// Mengubah banyak harga jual. `dry` hanya menghitung, tanpa menyimpan.
    pub fn bulk_price(&mut self, category: Option<i64>, bp: i64, amount: i64, round: i64, dry: bool) -> Result<Vec<PriceChange>> {
        if !(-9_000..=100_000).contains(&bp) || amount.abs() > 1_000_000_000 {
            return fail("Perubahan harganya tidak wajar");
        }
        let round = round.clamp(1, 100_000);
        let tx = self.db.transaction()?;
        let rows: Vec<(i64, String, i64)> = tx
            .prepare("SELECT id,name,price FROM products WHERE deleted=0 AND price>0 AND (?1 IS NULL OR category_id=?1) ORDER BY name COLLATE NOCASE")?
            .query_map([category], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut out = vec![];
        for (id, name, old) in rows {
            let raw = (old as i128 * (10_000 + bp as i128) + 5_000).div_euclid(10_000) as i64 + amount;
            let new = (raw + round / 2).div_euclid(round) * round;
            if !(1..=1_000_000_000).contains(&new) {
                return fail(format!("Harga {name} menjadi tidak wajar"));
            }
            if new != old {
                tx.execute("UPDATE products SET price=? WHERE id=?", params![new, id])?;
                out.push(PriceChange { name, old, new });
            }
        }
        if !dry {
            tx.commit()?;
        }
        Ok(out)
    }
}
