use crate::error::Result;
use crate::store::Store;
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
    pub products: Vec<Named>,
}

#[derive(Debug, Serialize)]
pub struct Point {
    pub key: String,
    pub total: i64,
}

#[derive(Debug, Serialize)]
pub struct Named {
    pub name: String,
    pub qty: i64,
    pub total: i64,
}

impl Store {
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
        let methods = named(
            "SELECT method,COUNT(*),SUM(total) t FROM sales WHERE void_at IS NULL AND day BETWEEN ? AND ? GROUP BY method ORDER BY t DESC",
        )?;
        let products = named(
            "SELECT i.name,SUM(i.qty) q,SUM(i.total) FROM sale_items i JOIN sales s ON s.id=i.sale_id
             WHERE s.void_at IS NULL AND s.day BETWEEN ? AND ? GROUP BY COALESCE(i.product_id, i.name) ORDER BY q DESC, 3 DESC LIMIT 10",
        )?;
        let void_count = self.db.query_row(
            "SELECT COUNT(*) FROM sales WHERE void_at IS NOT NULL AND day BETWEEN ? AND ?",
            [from, to],
            |r| r.get(0),
        )?;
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
                })
            },
        )?)
    }
}
