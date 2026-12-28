use crate::error::{Error, Result};
use crate::shifts::Move;
use crate::store::Store;
use chrono::{Days, NaiveDate};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Report {
    /// Uang yang diterima.
    pub total: i64,
    /// Penjualan tanpa pajak, layanan, dan pembulatan.
    pub net: i64,
    pub profit: i64,
    pub tax: i64,
    pub service: i64,
    pub discount: i64,
    pub count: i64,
    pub items: i64,
    pub void_count: i64,
    /// Per jam jika rentangnya satu hari, selain itu per tanggal.
    pub series: Vec<Point>,
    pub methods: Vec<Named>,
    pub products: Vec<ProductSum>,
    pub categories: Vec<Named>,
    /// Produk yang tidak terjual sama sekali, paling banyak 50.
    pub unsold: Vec<String>,
    /// Menurut jenis pesanan. Kosong jika tidak dipakai.
    pub order_types: Vec<Named>,
    /// Pelanggan dengan belanja terbanyak, paling banyak 5.
    pub customers: Vec<Named>,
    /// Uang kas yang dicatat di luar penjualan. Pengeluaran bernilai positif.
    /// Penjualan per kasir, hanya jika ada lebih dari satu.
    pub cashiers: Vec<Named>,
    /// Bagian dari `total` yang dicatat sebagai bon.
    pub debt: i64,
    /// Pembayaran bon yang diterima, untuk penjualan kapan pun.
    pub debt_paid: i64,
    pub expenses: i64,
    /// Penjualan pada rentang sama panjang tepat sebelumnya.
    pub previous: i64,
    pub cash_in: i64,
    pub cash_out: i64,
    /// Rincian uang kas, hanya jika rentangnya satu hari.
    pub moves: Vec<Move>,
}

#[derive(Debug, Serialize)]
pub struct Calendar {
    /// Hari yang punya penjualan saja.
    pub days: Vec<DaySum>,
    /// Tanggal penjualan pertama, supaya kalender tahu batas mundurnya.
    pub first: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct DaySum {
    pub day: String,
    pub total: i64,
    pub profit: i64,
    pub count: i64,
}

#[derive(Debug, Serialize)]
pub struct Point {
    pub key: String,
    pub total: i64,
}

#[derive(Debug, Serialize)]
pub struct ProductSum {
    pub name: String,
    pub qty: i64,
    pub total: i64,
    /// Sebelum diskon pesanan dan poin.
    pub profit: i64,
}

#[derive(Debug, Serialize)]
pub struct Named {
    pub name: String,
    pub qty: i64,
    pub total: i64,
}

impl Store {
    /// Batas waktu sebuah rentang tanggal setempat, dalam milidetik: [awal, akhir).
    pub(crate) fn span(&self, from: &str, to: &str) -> Result<(i64, i64)> {
        let start = |d: NaiveDate| d.and_hms_opt(0, 0, 0).unwrap_or_default().and_utc().timestamp_millis() - i64::from(self.tz_min) * 60_000;
        let parse = |d: &str| NaiveDate::parse_from_str(d, "%Y-%m-%d").map_err(|_| Error::User("Tanggal tidak dikenali".into()));
        let end = parse(to)?.checked_add_days(Days::new(1)).ok_or_else(|| Error::User("Tanggal tidak dikenali".into()))?;
        Ok((start(parse(from)?), start(end)))
    }

    /// Pemasukan per tanggal, untuk kalender.
    pub fn calendar(&self, from: &str, to: &str) -> Result<Calendar> {
        let days = self
            .db
            .prepare_cached(
                "SELECT day, SUM(total), SUM(total-tax-service-rounding-cost), COUNT(*)
                 FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ? GROUP BY day ORDER BY day",
            )?
            .query_map([from, to], |r| Ok(DaySum { day: r.get(0)?, total: r.get(1)?, profit: r.get(2)?, count: r.get(3)? }))?
            .collect::<rusqlite::Result<_>>()?;
        let first = self.db.query_row("SELECT MIN(day) FROM sales", [], |r| r.get(0))?;
        Ok(Calendar { days, first })
    }

    pub fn report(&self, from: &str, to: &str) -> Result<Report> {
        let named = |sql: &str| -> Result<Vec<Named>> {
            Ok(self
                .db
                .prepare_cached(sql)?
                .query_map([from, to], |r| Ok(Named { name: r.get(0)?, qty: r.get(1)?, total: r.get(2)? }))?
                .collect::<rusqlite::Result<_>>()?)
        };
        let key = if from == to { "printf('%02d',hour)" } else { "day" };
        let series = self
            .db
            .prepare_cached(&format!(
                "SELECT {key} k, SUM(total) FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ? GROUP BY k ORDER BY k"
            ))?
            .query_map([from, to], |r| Ok(Point { key: r.get(0)?, total: r.get(1)? }))?
            .collect::<rusqlite::Result<_>>()?;
        let mut methods = named(
            "SELECT method,COUNT(*),SUM(total-split_cash) t FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ? GROUP BY method ORDER BY t DESC",
        )?;
        let products = self
            .db
            .prepare_cached(
                "SELECT i.name,SUM(i.qty) q,SUM(i.total),SUM(i.total-i.cost*i.qty) FROM sale_items i JOIN sales s ON s.id=i.sale_id
                 WHERE s.void_at IS NULL AND s.day BETWEEN ? AND ? GROUP BY COALESCE(i.product_id, i.name) ORDER BY q DESC, 3 DESC LIMIT 100",
            )?
            .query_map([from, to], |r| Ok(ProductSum { name: r.get(0)?, qty: r.get(1)?, total: r.get(2)?, profit: r.get(3)? }))?
            .collect::<rusqlite::Result<_>>()?;
        let categories = named(
            "SELECT COALESCE(c.name,'Tanpa kategori') n,SUM(i.qty),SUM(i.total) t FROM sale_items i JOIN sales s ON s.id=i.sale_id
             LEFT JOIN products p ON p.id=i.product_id LEFT JOIN categories c ON c.id=p.category_id
             WHERE s.void_at IS NULL AND s.day BETWEEN ? AND ? GROUP BY n ORDER BY t DESC",
        )?;
        let unsold = self
            .db
            .prepare_cached(
                "SELECT name FROM products WHERE deleted=0 AND hidden=0 AND id NOT IN (
                   SELECT i.product_id FROM sale_items i JOIN sales s ON s.id=i.sale_id
                   WHERE i.product_id IS NOT NULL AND s.void_at IS NULL AND s.day BETWEEN ? AND ?)
                 ORDER BY name COLLATE NOCASE LIMIT 50",
            )?
            .query_map([from, to], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let order_types = named(
            "SELECT order_type,COUNT(*),SUM(total) t FROM sales WHERE void_at IS NULL AND order_type<>'' AND day BETWEEN ? AND ? GROUP BY order_type ORDER BY t DESC",
        )?;
        let customers = named(
            "SELECT customer,COUNT(*),SUM(total) t FROM sales WHERE void_at IS NULL AND customer<>'' AND day BETWEEN ? AND ?
             GROUP BY customer COLLATE NOCASE ORDER BY t DESC LIMIT 5",
        )?;
        let mut cashiers = named(
            "SELECT cashier,COUNT(*),SUM(total) t FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ? GROUP BY cashier ORDER BY t DESC",
        )?;
        if cashiers.len() < 2 {
            cashiers.clear();
        }
        let sum = |sql: &str, from: &str, to: &str| -> Result<i64> {
            Ok(self.db.prepare_cached(sql)?.query_row([from, to], |r| r.get(0))?)
        };
        // Bagian tunai dari pembayaran campur masuk ke baris tunai.
        let split = sum("SELECT COALESCE(SUM(split_cash),0) FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ?", from, to)?;
        if split > 0 {
            let cash = self.config().cash_name();
            match methods.iter_mut().find(|m| m.name == cash) {
                Some(m) => m.total += split,
                None => methods.push(Named { name: cash.into(), qty: 0, total: split }),
            }
            methods.sort_by_key(|m| std::cmp::Reverse(m.total));
        }
        let debt = sum("SELECT COALESCE(SUM(total-split_cash),0) FROM sales WHERE void_at IS NULL AND method_kind='debt' AND day BETWEEN ? AND ?", from, to)?;
        let debt_paid = sum("SELECT COALESCE(SUM(amount),0) FROM debt_payments WHERE day BETWEEN ? AND ?", from, to)?;
        let expenses = sum("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE day BETWEEN ? AND ?", from, to)?;
        let void_count = self.db.query_row(
            "SELECT COUNT(*) FROM sales WHERE void_at IS NOT NULL AND day BETWEEN ? AND ?",
            [from, to],
            |r| r.get(0),
        )?;
        let (start, end) = self.span(from, to)?;
        // `span` sudah memastikan tanggalnya benar.
        let previous = {
            let (a, days) = (self.local(start), (end - start) / 86_400_000);
            let back = |n: i64| (a - chrono::Duration::days(n)).format("%Y-%m-%d").to_string();
            sum("SELECT COALESCE(SUM(total),0) FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ?", &back(days), &back(1))?
        };
        let (cash_in, cash_out) = self.db.query_row(
            "SELECT COALESCE(SUM(MAX(amount,0)),0), COALESCE(SUM(MAX(-amount,0)),0) FROM cash_moves WHERE at>=? AND at<?",
            [start, end],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let moves = if from == to {
            self.db
                .prepare_cached("SELECT amount,note,at FROM cash_moves WHERE at>=? AND at<? ORDER BY id")?
                .query_map([start, end], |r| Ok(Move { amount: r.get(0)?, note: r.get(1)?, at: r.get(2)? }))?
                .collect::<rusqlite::Result<_>>()?
        } else {
            vec![]
        };
        Ok(self.db.query_row(
            "SELECT COALESCE(SUM(total),0), COALESCE(SUM(total-tax-service-rounding),0), COALESCE(SUM(cost),0),
                    COALESCE(SUM(tax),0), COALESCE(SUM(service),0), COALESCE(SUM(discount),0), COUNT(*), COALESCE(SUM(items),0)
             FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ?",
            [from, to],
            |r| {
                let net: i64 = r.get(1)?;
                Ok(Report {
                    total: r.get(0)?,
                    net,
                    profit: net - r.get::<_, i64>(2)?,
                    tax: r.get(3)?,
                    service: r.get(4)?,
                    discount: r.get(5)?,
                    count: r.get(6)?,
                    items: r.get(7)?,
                    void_count,
                    series,
                    methods,
                    products,
                    categories,
                    unsold,
                    order_types,
                    customers,
                    cashiers,
                    debt,
                    debt_paid,
                    expenses,
                    previous,
                    cash_in,
                    cash_out,
                    moves,
                })
            },
        )?)
    }
}
