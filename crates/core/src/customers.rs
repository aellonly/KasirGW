//! Pelanggan dikenali dari namanya, tanpa membedakan huruf besar dan kecil.

use crate::error::{fail, Result};
use crate::sales::{Sale, COLS};
use crate::store::Store;
use rusqlite::params;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Default, Serialize)]
pub struct Customer {
    pub name: String,
    pub phone: String,
    pub note: String,
    pub visits: i64,
    pub total: i64,
    /// 0 jika belum pernah belanja.
    pub last: i64,
    pub points: i64,
    /// Sisa bon.
    pub balance: i64,
}

impl Store {
    pub fn customers(&self) -> Result<Vec<Customer>> {
        let mut all: HashMap<String, Customer> = HashMap::new();
        let mut st = self.db.prepare_cached("SELECT name,phone,note FROM customers")?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            let c = Customer { name: r.get(0)?, phone: r.get(1)?, note: r.get(2)?, ..Default::default() };
            all.insert(c.name.to_ascii_lowercase(), c);
        }
        let mut st = self.db.prepare_cached(
            "SELECT customer,COUNT(*),SUM(total),MAX(at),SUM(points_earned-points_used) FROM sales
             WHERE customer<>'' AND void_at IS NULL GROUP BY customer COLLATE NOCASE",
        )?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            let name: String = r.get(0)?;
            let c = all.entry(name.to_ascii_lowercase()).or_insert_with(|| Customer { name, ..Default::default() });
            (c.visits, c.total, c.last, c.points) = (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?);
        }
        for d in self.debts()? {
            let c = all.entry(d.customer.to_ascii_lowercase()).or_insert_with(|| Customer { name: d.customer, ..Default::default() });
            c.balance = d.balance;
        }
        let mut out: Vec<Customer> = all.into_values().collect();
        out.sort_by(|a, b| b.last.cmp(&a.last).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok(out)
    }

    pub(crate) fn points(&self, customer: &str) -> Result<i64> {
        Ok(self
            .db
            .prepare_cached(
                "SELECT COALESCE(SUM(points_earned-points_used),0) FROM sales
                 WHERE customer<>'' AND void_at IS NULL AND customer=? COLLATE NOCASE",
            )?
            .query_row([customer.trim()], |r| r.get(0))?)
    }

    /// `old` diisi saat mengubah. Nama yang diganti ikut berubah di semua transaksinya,
    /// dan digabung jika nama barunya sudah dipakai.
    pub fn save_customer(&mut self, old: Option<&str>, name: &str, phone: &str, note: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() {
            return fail("Nama pelanggan belum diisi");
        }
        let rename = old.map(str::trim).filter(|o| *o != name);
        if rename.is_some() {
            self.require_owner()?;
        }
        let tx = self.db.transaction()?;
        if let Some(old) = rename {
            tx.execute("UPDATE sales SET customer=?1 WHERE customer<>'' AND customer=?2 COLLATE NOCASE", [name, old])?;
            tx.execute("UPDATE debt_payments SET customer=?1 WHERE customer=?2", [name, old])?;
            tx.execute("DELETE FROM customers WHERE name=?", [old])?;
        }
        tx.execute(
            "INSERT INTO customers(name,phone,note) VALUES (?1,?2,?3)
             ON CONFLICT(name) DO UPDATE SET name=?1, phone=?2, note=?3",
            params![name, phone.trim(), note.trim()],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Hanya menghapus kontaknya. Transaksi lama tetap tercatat.
    pub fn delete_customer(&mut self, name: &str) -> Result<()> {
        self.db.execute("DELETE FROM customers WHERE name=?", [name.trim()])?;
        Ok(())
    }

    pub fn customer_sales(&self, name: &str) -> Result<Vec<Sale>> {
        Ok(self
            .db
            .prepare_cached(&format!(
                "SELECT {COLS} FROM sales WHERE customer<>'' AND customer=? COLLATE NOCASE ORDER BY id DESC LIMIT 50"
            ))?
            .query_map([name.trim()], |r| self.read_sale(r))?
            .collect::<rusqlite::Result<_>>()?)
    }
}
