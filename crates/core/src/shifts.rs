use crate::error::{fail, Error, Result};
use crate::pricing::MAX_MONEY;
use crate::store::Store;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Shift {
    pub id: i64,
    pub cashier: String,
    pub opened_at: i64,
    pub opening_cash: i64,
    pub closed_at: Option<i64>,
    pub counted_cash: Option<i64>,
    pub note: String,
    /// Uang yang seharusnya ada di laci.
    pub expected_cash: i64,
    pub cash_sales: i64,
    pub other_sales: i64,
    pub sales_count: i64,
    pub moves: Vec<Move>,
}

#[derive(Debug, Serialize)]
pub struct Move {
    pub amount: i64,
    pub note: String,
    pub at: i64,
}

impl Store {
    pub(crate) fn open_shift_id(&self) -> Result<Option<i64>> {
        Ok(self
            .db
            .prepare_cached("SELECT id FROM shifts WHERE closed_at IS NULL")?
            .query_row([], |r| r.get(0))
            .optional()?)
    }

    fn shift(&self, id: i64) -> Result<Shift> {
        let mut s = self.db.query_row(
            "SELECT id,cashier,opened_at,opening_cash,closed_at,counted_cash,note,expected_cash FROM shifts WHERE id=?",
            [id],
            |r| {
                Ok(Shift {
                    id: r.get(0)?,
                    cashier: r.get(1)?,
                    opened_at: r.get(2)?,
                    opening_cash: r.get(3)?,
                    closed_at: r.get(4)?,
                    counted_cash: r.get(5)?,
                    note: r.get(6)?,
                    expected_cash: r.get::<_, Option<i64>>(7)?.unwrap_or(0),
                    cash_sales: 0,
                    other_sales: 0,
                    sales_count: 0,
                    moves: vec![],
                })
            },
        )?;
        (s.cash_sales, s.other_sales, s.sales_count) = self.db.query_row(
            "SELECT COALESCE(SUM(CASE WHEN method_kind='cash' THEN total ELSE split_cash END),0),
                    COALESCE(SUM(CASE WHEN method_kind<>'cash' THEN total-split_cash END),0), COUNT(*)
             FROM sales WHERE shift_id=? AND void_at IS NULL",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        s.moves = self
            .db
            .prepare_cached("SELECT amount,note,at FROM cash_moves WHERE shift_id=? ORDER BY id")?
            .query_map([id], |r| Ok(Move { amount: r.get(0)?, note: r.get(1)?, at: r.get(2)? }))?
            .collect::<rusqlite::Result<_>>()?;
        // Setelah ditutup, angka yang dipakai adalah angka saat penutupan.
        if s.closed_at.is_none() {
            s.expected_cash = s.opening_cash + s.cash_sales + s.moves.iter().map(|m| m.amount).sum::<i64>();
        }
        Ok(s)
    }

    pub fn shift_now(&self) -> Result<Option<Shift>> {
        self.open_shift_id()?.map(|id| self.shift(id)).transpose()
    }

    pub fn open_shift(&mut self, cashier: &str, cash: i64) -> Result<Shift> {
        if self.open_shift_id()?.is_some() {
            return fail("Kas sudah dibuka");
        }
        if !(0..=MAX_MONEY).contains(&cash) {
            return fail("Modal awal tidak wajar");
        }
        self.db.execute(
            "INSERT INTO shifts(cashier,opened_at,opening_cash) VALUES (?,?,?)",
            params![cashier.trim(), self.now(), cash],
        )?;
        self.shift(self.db.last_insert_rowid())
    }

    pub fn cash_move(&mut self, amount: i64, note: &str) -> Result<Shift> {
        let id = self.open_shift_id()?.ok_or_else(|| Error::User("Buka kas dulu".into()))?;
        if amount == 0 || amount.abs() > MAX_MONEY {
            return fail("Nominal belum diisi");
        }
        if note.trim().is_empty() {
            return fail("Tulis keterangannya, misalnya \"Beli es batu\"");
        }
        self.db.execute(
            "INSERT INTO cash_moves(shift_id,amount,note,at) VALUES (?,?,?,?)",
            params![id, amount, note.trim(), self.now()],
        )?;
        self.shift(id)
    }

    pub fn close_shift(&mut self, counted: i64, note: &str) -> Result<Shift> {
        let s = self.shift_now()?.ok_or_else(|| Error::User("Kas belum dibuka".into()))?;
        if !(0..=MAX_MONEY).contains(&counted) {
            return fail("Jumlah uang tidak wajar");
        }
        self.db.execute(
            "UPDATE shifts SET closed_at=?,expected_cash=?,counted_cash=?,note=? WHERE id=?",
            params![self.now(), s.expected_cash, counted, note.trim(), s.id],
        )?;
        self.shift(s.id)
    }

    /// Kas yang sudah ditutup: 30 terakhir, atau semua yang berjalan pada tanggal `day`.
    pub fn shifts(&self, day: Option<&str>) -> Result<Vec<Shift>> {
        let (start, end) = day.map_or(Ok((0, i64::MAX)), |d| self.span(d, d))?;
        let limit = if day.is_some() { -1 } else { 30 };
        let ids: Vec<i64> = self
            .db
            .prepare_cached("SELECT id FROM shifts WHERE closed_at>=? AND opened_at<? ORDER BY id DESC LIMIT ?")?
            .query_map([start, end, limit], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        ids.into_iter().map(|id| self.shift(id)).collect()
    }
}
