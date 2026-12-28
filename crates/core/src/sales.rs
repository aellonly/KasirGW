use crate::error::{fail, Error, Result};
use crate::options::{choice_text, reprice, Choice};
use crate::pricing::{line_total, totals, Cart, Totals, MAX_MONEY};
use crate::products::{csv_safe, finish, move_stock};
use crate::store::Store;
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
pub struct Checkout {
    pub request_id: String,
    pub cart: Cart,
    /// `id` metode dari pengaturan.
    pub method: String,
    pub paid: i64,
    pub cashier: String,
    /// Total yang dilihat kasir. Kalau berbeda, transaksi ditolak.
    pub expected_total: i64,
    /// Bagian yang dibayar tunai jika sisanya memakai cara lain atau dicatat sebagai bon.
    #[serde(default)]
    pub split_cash: i64,
}

#[derive(Debug, Serialize)]
pub struct Quote {
    #[serde(flatten)]
    pub totals: Totals,
    /// Harga satuan tiap baris setelah varian, grosir, dan promo.
    pub prices: Vec<i64>,
}

#[derive(Debug, Serialize)]
pub struct Sale {
    pub id: i64,
    pub no: String,
    pub at: i64,
    /// Waktu setempat siap tampil, dipakai juga di struk.
    pub time: String,
    pub cashier: String,
    pub customer: String,
    pub note: String,
    pub items: i64,
    pub subtotal: i64,
    pub discount: i64,
    pub service: i64,
    pub tax: i64,
    pub tax_name: String,
    pub tax_inclusive: bool,
    pub rounding: i64,
    pub total: i64,
    pub method: String,
    pub method_kind: String,
    pub paid: i64,
    pub change: i64,
    pub void_at: Option<i64>,
    pub void_reason: String,
    pub split_cash: i64,
    /// Cara bayar tanpa bagian tunainya.
    pub main_method: String,
    pub points_earned: i64,
    pub points_used: i64,
    pub points_value: i64,
    pub queue: i64,
    pub order_type: String,
    pub discount_name: String,
    pub lines: Vec<SaleLine>,
}

#[derive(Debug, Serialize)]
pub struct SaleLine {
    pub product_id: Option<i64>,
    pub name: String,
    pub price: i64,
    pub qty: i64,
    pub discount: i64,
    pub total: i64,
    pub note: String,
    pub choices: Vec<Choice>,
}

#[derive(Debug, Serialize)]
pub struct SalePage {
    pub rows: Vec<Sale>,
    pub count: i64,
    pub sum: i64,
}

#[derive(Debug, Serialize)]
pub struct Held {
    pub id: i64,
    pub label: String,
    pub at: i64,
    pub cart: Cart,
}

pub(crate) const COLS: &str = "id,no,at,cashier,customer,note,items,subtotal,discount,service,tax,tax_name,\
    tax_inclusive,rounding,total,method,method_kind,paid,change,void_at,void_reason,split_cash,points_earned,points_used,points_value,queue,order_type,discount_name";

/// Potongan yang diketik kasir sendiri. Diskon tersimpan dan poin tidak ikut dihitung.
fn over_limit(cart: &Cart, t: &Totals, limit_bp: i64) -> bool {
    let gross: i64 = cart.lines.iter().map(|l| l.price * l.qty).sum();
    let typed = gross - t.subtotal + if cart.discount_name.is_empty() { t.discount - t.points_value } else { 0 };
    typed as i128 * 10_000 > gross as i128 * limit_bp as i128
}

impl Store {
    pub(crate) fn read_sale(&self, r: &Row) -> rusqlite::Result<Sale> {
        let at = r.get(2)?;
        let main_method: String = r.get(15)?;
        let split_cash: i64 = r.get(21)?;
        Ok(Sale {
            id: r.get(0)?,
            no: r.get(1)?,
            at,
            time: self.local(at).format("%d/%m/%Y %H:%M").to_string(),
            cashier: r.get(3)?,
            customer: r.get(4)?,
            note: r.get(5)?,
            items: r.get(6)?,
            subtotal: r.get(7)?,
            discount: r.get(8)?,
            service: r.get(9)?,
            tax: r.get(10)?,
            tax_name: r.get(11)?,
            tax_inclusive: r.get(12)?,
            rounding: r.get(13)?,
            total: r.get(14)?,
            method: if split_cash > 0 { format!("{} + {main_method}", self.config().cash_name()) } else { main_method.clone() },
            main_method,
            split_cash,
            points_earned: r.get(22)?,
            points_used: r.get(23)?,
            points_value: r.get(24)?,
            queue: r.get(25)?,
            order_type: r.get(26)?,
            discount_name: r.get(27)?,
            method_kind: r.get(16)?,
            paid: r.get(17)?,
            change: r.get(18)?,
            void_at: r.get(19)?,
            void_reason: r.get(20)?,
            lines: vec![],
        })
    }

    /// Menghitung keranjang dengan harga dari database.
    pub fn quote(&self, mut cart: Cart) -> Result<Quote> {
        reprice(&self.db, &mut cart, &self.day_hour(self.now()).0)?;
        Ok(Quote { totals: totals(&cart, self.config())?, prices: cart.lines.iter().map(|l| l.price).collect() })
    }

    pub fn checkout(&mut self, mut c: Checkout) -> Result<Sale> {
        if c.request_id.is_empty() {
            return fail("Transaksi tidak lengkap");
        }
        // Tombol tertekan dua kali: kembalikan transaksi yang sudah tercatat.
        let done: Option<i64> = self
            .db
            .query_row("SELECT id FROM sales WHERE request_id=?", [&c.request_id], |r| r.get(0))
            .optional()?;
        if let Some(id) = done {
            return self.sale(id);
        }
        if c.cart.lines.is_empty() {
            return fail("Keranjang masih kosong");
        }
        let cfg = self.config().clone();
        let method = cfg
            .methods
            .iter()
            .find(|m| m.id == c.method && m.enabled)
            .ok_or_else(|| Error::User("Metode bayar tidak aktif".into()))?;
        if cfg.require_customer && c.cart.customer.trim().is_empty() {
            return fail("Isi nama pelanggan dulu");
        }
        if cfg.require_cashier && !cfg.cashiers.is_empty() && !cfg.cashiers.iter().any(|k| k == c.cashier.trim()) {
            return fail("Pilih nama kasir dulu");
        }
        // Jenis yang sudah dihapus dari pengaturan diganti dengan yang pertama.
        let order_type = cfg.order_types.iter().find(|t| **t == c.cart.order_type).or(cfg.order_types.first()).cloned().unwrap_or_default();
        let owner = self.is_owner()?;
        let shift = self.open_shift_id()?;
        if cfg.require_shift && shift.is_none() {
            return fail("Buka kas dulu sebelum menerima pembayaran");
        }
        let at = self.now();
        let (day, hour) = self.day_hour(at);
        let points = if c.cart.points > 0 { self.points(&c.cart.customer)? } else { 0 };
        let tx = self.db.transaction()?;

        // Nama, harga, dan modal selalu diambil dari database, bukan dari layar.
        let costs = reprice(&tx, &mut c.cart, &day)?;
        let t = totals(&c.cart, &cfg)?;
        let cash = method.kind == "cash";
        let total = if cash { t.cash_total } else { t.total };
        if total != c.expected_total {
            return fail("Harga berubah. Periksa lagi keranjangnya");
        }
        if !owner && over_limit(&c.cart, &t, cfg.staff_discount_bp) {
            return Err(Error::Locked);
        }
        let debt = method.kind == "debt";
        if debt && c.cart.customer.trim().is_empty() {
            return fail("Isi nama pelanggan untuk mencatat bon");
        }
        let paid = if cash { c.paid } else if debt { 0 } else { total };
        if c.split_cash < 0 || (c.split_cash > 0 && (cash || c.split_cash >= total)) {
            return fail("Bagian tunai harus lebih kecil dari total belanja");
        }
        let paid = if debt { c.split_cash } else { paid };
        if t.points_used > points {
            return fail(format!("Poin {} tinggal {}", c.cart.customer.trim(), points.max(0)));
        }
        let earned = if cfg.points_per > 0 && !debt && !c.cart.customer.trim().is_empty() { total / cfg.points_per } else { 0 };
        if paid < total && !debt {
            return fail("Uang yang diterima kurang");
        }
        if paid > MAX_MONEY {
            return fail("Uang yang diterima tidak wajar");
        }
        let cost: i64 = c.cart.lines.iter().zip(&costs).map(|(l, (cost, _))| cost * l.qty).sum();
        let seq: i64 = tx.query_row("SELECT COUNT(*)+1 FROM sales WHERE day=?", [&day], |r| r.get(0))?;
        let no = format!("{}{}-{seq:04}", cfg.invoice_prefix, day[2..].replace('-', ""));
        tx.execute(
            "INSERT INTO sales(request_id,no,at,day,hour,cashier,customer,note,shift_id,items,subtotal,discount,
              service,tax,tax_name,tax_inclusive,rounding,total,cost,method,method_kind,paid,change,
              split_cash,points_earned,points_used,points_value,queue,order_type,discount_name)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            params![
                c.request_id, no, at, day, hour, c.cashier.trim(), c.cart.customer.trim(), c.cart.note.trim(),
                shift, t.items, t.subtotal, t.discount, t.service, t.tax, cfg.tax_name, cfg.tax_inclusive,
                if cash { t.cash_rounding } else { 0 }, total, cost, method.name, method.kind, paid, (paid - total).max(0),
                c.split_cash, earned, t.points_used, t.points_value, if cfg.queue_numbers { seq } else { 0 },
                order_type, if t.discount > t.points_value { c.cart.discount_name.as_str() } else { "" }
            ],
        )?;
        let sale_id = tx.last_insert_rowid();
        for (l, (cost, tracked)) in c.cart.lines.iter().zip(&costs) {
            tx.prepare_cached(
                "INSERT INTO sale_items(sale_id,product_id,name,price,cost,qty,discount,total,note,tracked,choices)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            )?
            .execute(params![
                sale_id, l.product_id, l.name, l.price, cost, l.qty,
                l.discount.clamp(0, l.price * l.qty), line_total(l), l.note.trim(), tracked, serde_json::to_string(&l.choices)?
            ])?;
            if let (Some(id), true) = (l.product_id, *tracked) {
                let after = move_stock(&tx, id, -l.qty, &format!("Terjual {no}"), at)?;
                if after.is_some_and(|a| a < 0) && !cfg.allow_negative_stock {
                    return fail(format!("Stok {} tinggal {}", l.name, after.unwrap_or(0) + l.qty));
                }
            }
        }
        tx.commit()?;
        self.sale(sale_id)
    }

    pub fn sale(&self, id: i64) -> Result<Sale> {
        let mut s = self
            .db
            .prepare_cached(&format!("SELECT {COLS} FROM sales WHERE id=?"))?
            .query_row([id], |r| self.read_sale(r))
            .optional()?
            .ok_or_else(|| Error::User("Transaksi tidak ditemukan".into()))?;
        s.lines = self
            .db
            .prepare_cached("SELECT name,price,qty,discount,total,note,product_id,choices FROM sale_items WHERE sale_id=? ORDER BY id")?
            .query_map([id], |r| {
                Ok(SaleLine {
                    name: r.get(0)?,
                    price: r.get(1)?,
                    qty: r.get(2)?,
                    discount: r.get(3)?,
                    total: r.get(4)?,
                    note: r.get(5)?,
                    product_id: r.get(6)?,
                    choices: serde_json::from_str(&r.get::<_, String>(7)?).unwrap_or_default(),
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(s)
    }

    pub fn sales(&self, from: &str, to: &str, query: &str, limit: i64, offset: i64) -> Result<SalePage> {
        let filter = "day BETWEEN ?1 AND ?2 AND (?3='' OR instr(lower(no||' '||customer||' '||method), lower(?3))>0)";
        let q = query.trim();
        let (count, sum) = self.db.query_row(
            &format!("SELECT COUNT(*), COALESCE(SUM(CASE WHEN void_at IS NULL THEN total END),0) FROM sales WHERE {filter}"),
            params![from, to, q],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let rows = self
            .db
            .prepare_cached(&format!("SELECT {COLS} FROM sales WHERE {filter} ORDER BY id DESC LIMIT ?4 OFFSET ?5"))?
            .query_map(params![from, to, q, limit.clamp(1, 200), offset.max(0)], |r| self.read_sale(r))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(SalePage { rows, count, sum })
    }

    /// Membatalkan transaksi dan mengembalikan stok. Catatannya tetap disimpan.
    pub fn void_sale(&mut self, id: i64, reason: &str) -> Result<Sale> {
        if reason.trim().is_empty() {
            return fail("Tulis alasan pembatalan");
        }
        let at = self.now();
        let now_shift = self.open_shift_id()?;
        let tx = self.db.transaction()?;
        let (no, cash, shift): (String, i64, Option<i64>) = tx
            .query_row(
                "UPDATE sales SET void_at=?, void_reason=? WHERE id=? AND void_at IS NULL RETURNING no,CASE method_kind WHEN 'cash' THEN total ELSE split_cash END,shift_id",
                params![at, reason.trim(), id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
            .ok_or_else(|| Error::User("Transaksi ini sudah dibatalkan".into()))?;
        let items: Vec<(i64, i64)> = tx
            .prepare("SELECT product_id,qty FROM sale_items WHERE sale_id=? AND tracked=1 AND product_id IS NOT NULL")?
            .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        for (pid, qty) in items {
            move_stock(&tx, pid, qty, &format!("Batal {no}"), at)?;
        }
        // Uang dari kas lama dikembalikan lewat laci yang sedang terbuka.
        if let Some(now) = now_shift {
            if shift != Some(now) && cash > 0 {
                tx.execute(
                    "INSERT INTO cash_moves(shift_id,amount,note,at) VALUES (?,?,?,?)",
                    params![now, -cash, format!("Pengembalian {no}"), at],
                )?;
            }
        }
        tx.commit()?;
        self.sale(id)
    }

    pub fn hold(&mut self, label: &str, cart: &Cart) -> Result<()> {
        if cart.lines.is_empty() {
            return fail("Keranjang masih kosong");
        }
        self.db.execute(
            "INSERT INTO held(label,at,cart) VALUES (?,?,?)",
            params![label.trim(), self.now(), serde_json::to_string(cart)?],
        )?;
        Ok(())
    }

    pub fn held(&self) -> Result<Vec<Held>> {
        let rows: Vec<(i64, String, i64, String)> = self
            .db
            .prepare_cached("SELECT id,label,at,cart FROM held ORDER BY id")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<rusqlite::Result<_>>()?;
        rows.into_iter()
            .map(|(id, label, at, cart)| Ok(Held { id, label, at, cart: serde_json::from_str(&cart)? }))
            .collect()
    }

    /// Mengambil pesanan tersimpan sekaligus menghapusnya dari daftar.
    pub fn take_held(&mut self, id: i64) -> Result<Cart> {
        let j: String = self
            .db
            .query_row("DELETE FROM held WHERE id=? RETURNING cart", [id], |r| r.get(0))
            .optional()?
            .ok_or_else(|| Error::User("Pesanan ini sudah diambil".into()))?;
        Ok(serde_json::from_str(&j)?)
    }

    pub fn export_sales(&self, from: &str, to: &str) -> Result<String> {
        let mut w = csv::Writer::from_writer(vec![]);
        w.write_record([
            "nomor", "waktu", "kasir", "pelanggan", "produk", "harga", "jumlah", "potongan", "total baris",
            "total transaksi", "metode", "status", "jenis pesanan",
        ])?;
        let mut st = self.db.prepare(
            "SELECT s.no,s.at,s.cashier,s.customer,i.name,i.price,i.qty,i.discount,i.total,s.total,s.method,s.void_at,i.choices,s.split_cash,s.order_type
             FROM sales s JOIN sale_items i ON i.sale_id=s.id WHERE s.day BETWEEN ? AND ? ORDER BY s.id,i.id",
        )?;
        let mut rows = st.query([from, to])?;
        while let Some(r) = rows.next()? {
            let n = |i| r.get::<_, i64>(i).map(|v| v.to_string());
            w.write_record([
                r.get(0)?,
                self.local(r.get(1)?).format("%Y-%m-%d %H:%M").to_string(),
                csv_safe(&r.get::<_, String>(2)?),
                csv_safe(&r.get::<_, String>(3)?),
                csv_safe(&{
                    let c = choice_text(&serde_json::from_str::<Vec<Choice>>(&r.get::<_, String>(12)?).unwrap_or_default());
                    let name: String = r.get(4)?;
                    if c.is_empty() { name } else { format!("{name} ({c})") }
                }),
                n(5)?, n(6)?, n(7)?, n(8)?, n(9)?,
                csv_safe(&{
                    let method: String = r.get(10)?;
                    if r.get::<_, i64>(13)? > 0 { format!("{} + {method}", self.config().cash_name()) } else { method }
                }),
                if r.get::<_, Option<i64>>(11)?.is_some() { "batal" } else { "lunas" }.to_string(),
                csv_safe(&r.get::<_, String>(14)?),
            ])?;
        }
        finish(w)
    }
}
