//! Uang di luar penjualan langsung: bon pelanggan dan pengeluaran usaha.

use crate::error::{fail, Error, Result};
use crate::pricing::MAX_MONEY;
use crate::store::Store;
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Debt {
    pub customer: String,
    /// Sisa bon. Negatif berarti pelanggan kelebihan bayar.
    pub balance: i64,
    pub at: i64,
}

#[derive(Debug, Serialize)]
pub struct DebtEntry {
    /// Terisi jika baris ini penjualan.
    pub sale_id: Option<i64>,
    /// Terisi jika baris ini pembayaran.
    pub payment_id: Option<i64>,
    /// Nomor transaksi atau cara bayar.
    pub label: String,
    /// Positif menambah bon, negatif menguranginya.
    pub amount: i64,
    pub at: i64,
}

#[derive(Debug, Serialize)]
pub struct Expense {
    pub id: i64,
    pub day: String,
    pub amount: i64,
    pub category: String,
    pub note: String,
    pub from_drawer: bool,
}

fn cash_move(db: &Connection, shift: i64, amount: i64, note: &str, at: i64) -> Result<()> {
    db.execute("INSERT INTO cash_moves(shift_id,amount,note,at) VALUES (?,?,?,?)", params![shift, amount, note, at])?;
    Ok(())
}

fn amount_ok(v: i64) -> Result<()> {
    if (1..=MAX_MONEY).contains(&v) { Ok(()) } else { fail("Nominal belum benar") }
}

impl Store {
    pub fn debts(&self) -> Result<Vec<Debt>> {
        Ok(self
            .db
            .prepare_cached(
                "SELECT customer, SUM(amount) b, MAX(at) FROM (
                   SELECT customer, total-split_cash amount, at FROM sales WHERE method_kind='debt' AND void_at IS NULL
                   UNION ALL SELECT customer, -amount, at FROM debt_payments)
                 GROUP BY customer COLLATE NOCASE HAVING b<>0 ORDER BY b DESC",
            )?
            .query_map([], |r| Ok(Debt { customer: r.get(0)?, balance: r.get(1)?, at: r.get(2)? }))?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn debt_history(&self, customer: &str) -> Result<Vec<DebtEntry>> {
        Ok(self
            .db
            .prepare_cached(
                "SELECT id, NULL, no, total-split_cash, at FROM sales
                   WHERE method_kind='debt' AND void_at IS NULL AND customer=?1 COLLATE NOCASE
                 UNION ALL SELECT NULL, id, method, -amount, at FROM debt_payments WHERE customer=?1 COLLATE NOCASE
                 ORDER BY 5 DESC LIMIT 200",
            )?
            .query_map([customer.trim()], |r| {
                Ok(DebtEntry { sale_id: r.get(0)?, payment_id: r.get(1)?, label: r.get(2)?, amount: r.get(3)?, at: r.get(4)? })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    fn debt_balance(&self, customer: &str) -> Result<i64> {
        Ok(self.db.query_row(
            "SELECT (SELECT COALESCE(SUM(total-split_cash),0) FROM sales WHERE method_kind='debt' AND void_at IS NULL AND customer=?1 COLLATE NOCASE)
                  - (SELECT COALESCE(SUM(amount),0) FROM debt_payments WHERE customer=?1 COLLATE NOCASE)",
            [customer],
            |r| r.get(0),
        )?)
    }

    /// Mencatat pembayaran bon. Mengembalikan sisa bonnya.
    pub fn pay_debt(&mut self, customer: &str, amount: i64, method: &str) -> Result<i64> {
        let customer = customer.trim();
        amount_ok(amount)?;
        let left = self.debt_balance(customer)?;
        if amount > left {
            return fail(format!("Bon {customer} tinggal {}", crate::receipt::rupiah(left.max(0))));
        }
        let (name, kind) = self
            .config()
            .methods
            .iter()
            .find(|m| m.id == method && m.enabled && m.kind != "debt")
            .map(|m| (m.name.clone(), m.kind.clone()))
            .ok_or_else(|| Error::User("Metode bayar tidak aktif".into()))?;
        // Uang tunai masuk laci, jadi ikut dihitung saat tutup kas.
        let drawer = if kind == "cash" { self.open_shift_id()? } else { None };
        let at = self.now();
        let day = self.day_hour(at).0;
        let tx = self.db.transaction()?;
        tx.execute(
            "INSERT INTO debt_payments(customer,amount,method,drawer,day,at) VALUES (?,?,?,?,?,?)",
            params![customer, amount, name, drawer.is_some(), day, at],
        )?;
        if let Some(shift) = drawer {
            cash_move(&tx, shift, amount, &format!("Bayar bon {customer}"), at)?;
        }
        tx.commit()?;
        Ok(left - amount)
    }

    /// Menghapus pembayaran yang salah catat.
    pub fn undo_debt_payment(&mut self, id: i64) -> Result<()> {
        let shift = self.open_shift_id()?;
        let at = self.now();
        let tx = self.db.transaction()?;
        let (customer, amount, drawer): (String, i64, bool) = tx
            .query_row("DELETE FROM debt_payments WHERE id=? RETURNING customer,amount,drawer", [id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?
            .ok_or_else(|| Error::User("Pembayaran ini sudah dihapus".into()))?;
        if let (true, Some(shift)) = (drawer, shift) {
            cash_move(&tx, shift, -amount, &format!("Koreksi bon {customer}"), at)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn add_expense(&mut self, day: &str, amount: i64, category: &str, note: &str, from_drawer: bool) -> Result<i64> {
        amount_ok(amount)?;
        let at = self.now();
        if NaiveDate::parse_from_str(day, "%Y-%m-%d").is_err() || day.len() != 10 || *day > *self.day_hour(at).0 {
            return fail("Tanggal pengeluaran belum benar");
        }
        let (category, note) = (category.trim(), note.trim());
        if category.is_empty() {
            return fail("Pilih jenis pengeluarannya");
        }
        let shift = self.open_shift_id()?;
        if from_drawer && shift.is_none() {
            return fail("Buka kas dulu untuk mengambil uang dari laci");
        }
        let tx = self.db.transaction()?;
        tx.execute(
            "INSERT INTO expenses(day,amount,category,note,drawer,at) VALUES (?,?,?,?,?,?)",
            params![day, amount, category, note, from_drawer, at],
        )?;
        let id = tx.last_insert_rowid();
        if let (true, Some(shift)) = (from_drawer, shift) {
            cash_move(&tx, shift, -amount, if note.is_empty() { category } else { note }, at)?;
        }
        tx.commit()?;
        Ok(id)
    }

    /// Menghapus pengeluaran. Uang dari laci dikembalikan ke kas yang sedang terbuka.
    pub fn delete_expense(&mut self, id: i64) -> Result<()> {
        let shift = self.open_shift_id()?;
        let at = self.now();
        let tx = self.db.transaction()?;
        let (amount, category, drawer): (i64, String, bool) = tx
            .query_row("DELETE FROM expenses WHERE id=? RETURNING amount,category,drawer", [id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?
            .ok_or_else(|| Error::User("Pengeluaran ini sudah dihapus".into()))?;
        if let (true, Some(shift)) = (drawer, shift) {
            cash_move(&tx, shift, amount, &format!("Koreksi {category}"), at)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn expenses(&self, from: &str, to: &str) -> Result<Vec<Expense>> {
        Ok(self
            .db
            .prepare_cached("SELECT id,day,amount,category,note,drawer FROM expenses WHERE day BETWEEN ? AND ? ORDER BY day DESC, id DESC LIMIT 500")?
            .query_map([from, to], |r| {
                Ok(Expense { id: r.get(0)?, day: r.get(1)?, amount: r.get(2)?, category: r.get(3)?, note: r.get(4)?, from_drawer: r.get(5)? })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }
}
