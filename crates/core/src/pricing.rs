//! Perhitungan harga. Semua uang dalam rupiah bulat, tanpa pecahan desimal.

use crate::config::Config;
use crate::error::{fail, Result};
use crate::options::Choice;
use serde::{Deserialize, Serialize};

pub const MAX_MONEY: i64 = 1_000_000_000_000;
pub const MAX_QTY: i64 = 100_000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CartLine {
    /// Kosong untuk barang manual.
    pub product_id: Option<i64>,
    pub name: String,
    pub price: i64,
    pub qty: i64,
    /// Potongan untuk seluruh baris, dalam rupiah.
    #[serde(default)]
    pub discount: i64,
    #[serde(default)]
    pub note: String,
    /// Varian dan tambahan yang dipilih.
    #[serde(default)]
    pub choices: Vec<Choice>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Cart {
    pub lines: Vec<CartLine>,
    /// "amount" atau "percent" (persen dikali 100).
    #[serde(default)]
    pub discount_kind: String,
    #[serde(default)]
    pub discount_value: i64,
    /// Nama diskon tersimpan. Jika terisi, besarnya diambil dari pengaturan, bukan dari dua kolom di atas.
    #[serde(default)]
    pub discount_name: String,
    #[serde(default)]
    pub order_type: String,
    /// Poin yang ingin ditukar.
    #[serde(default)]
    pub points: i64,
    #[serde(default)]
    pub customer: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Totals {
    pub items: i64,
    pub subtotal: i64,
    /// Termasuk nilai poin yang ditukar.
    pub discount: i64,
    pub points_used: i64,
    pub points_value: i64,
    pub service: i64,
    pub tax: i64,
    pub total: i64,
    /// Selisih pembulatan khusus tunai, bisa negatif.
    pub cash_rounding: i64,
    pub cash_total: i64,
}

/// `value * bp / 10_000`, dibulatkan ke rupiah terdekat.
fn percent(value: i64, bp: i64) -> i64 {
    ((value as i128 * bp as i128 + 5_000) / 10_000) as i64
}

pub fn line_total(l: &CartLine) -> i64 {
    let gross = l.price * l.qty;
    gross - l.discount.clamp(0, gross)
}

pub fn totals(cart: &Cart, cfg: &Config) -> Result<Totals> {
    let mut subtotal = 0i64;
    let mut items = 0i64;
    for l in &cart.lines {
        if !(1..=MAX_QTY).contains(&l.qty) {
            return fail(format!("Jumlah {} tidak wajar", l.name));
        }
        if !(0..=MAX_MONEY / MAX_QTY * 100).contains(&l.price) {
            return fail(format!("Harga {} tidak wajar", l.name));
        }
        subtotal += line_total(l);
        items += l.qty;
        if subtotal > MAX_MONEY {
            return fail("Nilai belanja terlalu besar");
        }
    }
    let (kind, value) = if cart.discount_name.is_empty() {
        (cart.discount_kind.as_str(), cart.discount_value)
    } else {
        // Diskon yang sudah dihapus atau belum mencapai belanja minimal bernilai nol.
        cfg.discounts
            .iter()
            .find(|d| d.name == cart.discount_name && subtotal >= d.min)
            .map_or(("amount", 0), |d| (d.kind.as_str(), d.value))
    };
    let discount = match kind {
        "percent" => percent(subtotal, value.clamp(0, 10_000)),
        _ => value.clamp(0, subtotal),
    };
    let left = subtotal - discount;
    let (points_used, points_value) = if cfg.points_per > 0 && cfg.point_value > 0 && cart.points > 0 {
        // Poin tidak dipakai lebih banyak dari yang dibutuhkan.
        let n = cart.points.min((left + cfg.point_value - 1) / cfg.point_value);
        (n, (n * cfg.point_value).min(left))
    } else {
        (0, 0)
    };
    let discount = discount + points_value;
    let base = subtotal - discount;
    let service = percent(base, cfg.service_bp);
    let taxable = base + service;
    let (tax, total) = if !cfg.tax_enabled || cfg.tax_bp == 0 {
        (0, taxable)
    } else if cfg.tax_inclusive {
        // Pajak sudah ada di dalam harga: ambil bagiannya saja.
        let d = 10_000 + cfg.tax_bp as i128;
        let net = (taxable as i128 * 10_000 + d / 2) / d;
        (taxable - net as i64, taxable)
    } else {
        let t = percent(taxable, cfg.tax_bp);
        (t, taxable + t)
    };
    let cash_total = if cfg.rounding > 0 {
        let r = (total + cfg.rounding / 2) / cfg.rounding * cfg.rounding;
        // Belanja kecil tidak boleh berubah menjadi gratis.
        if r == 0 { total } else { r }
    } else {
        total
    };
    Ok(Totals {
        items,
        subtotal,
        discount,
        points_used,
        points_value,
        service,
        tax,
        total,
        cash_rounding: cash_total - total,
        cash_total,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cart(lines: &[(i64, i64, i64)]) -> Cart {
        Cart {
            lines: lines
                .iter()
                .map(|&(price, qty, discount)| CartLine {
                    name: "x".into(),
                    price,
                    qty,
                    discount,
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        }
    }

    #[test]
    fn plain_sum_and_line_discount() {
        let t = totals(&cart(&[(15_000, 2, 0), (5_000, 1, 1_000)]), &Config::default()).unwrap();
        assert_eq!((t.items, t.subtotal, t.total), (3, 34_000, 34_000));
    }

    #[test]
    fn exclusive_tax_with_service_and_percent_discount() {
        let mut c = cart(&[(100_000, 1, 0)]);
        c.discount_kind = "percent".into();
        c.discount_value = 1_000;
        let cfg = Config { tax_enabled: true, tax_bp: 1_000, service_bp: 500, ..Default::default() };
        let t = totals(&c, &cfg).unwrap();
        assert_eq!((t.discount, t.service, t.tax, t.total), (10_000, 4_500, 9_450, 103_950));
    }

    #[test]
    fn inclusive_tax_keeps_total() {
        let cfg = Config { tax_enabled: true, tax_bp: 1_100, tax_inclusive: true, ..Default::default() };
        let t = totals(&cart(&[(111_000, 1, 0)]), &cfg).unwrap();
        assert_eq!((t.tax, t.total), (11_000, 111_000));
    }

    #[test]
    fn rounding_only_affects_cash() {
        let cfg = Config { rounding: 500, ..Default::default() };
        let t = totals(&cart(&[(10_250, 1, 0)]), &cfg).unwrap();
        assert_eq!((t.total, t.cash_total, t.cash_rounding), (10_250, 10_500, 250));
        let t = totals(&cart(&[(100, 1, 0)]), &cfg).unwrap();
        assert_eq!(t.cash_total, 100);
    }

    #[test]
    fn discount_never_goes_below_zero() {
        let mut c = cart(&[(5_000, 1, 99_999)]);
        c.discount_value = 50_000;
        assert_eq!(totals(&c, &Config::default()).unwrap().total, 0);
    }

    #[test]
    fn rejects_silly_input() {
        assert!(totals(&cart(&[(5_000, 0, 0)]), &Config::default()).is_err());
        assert!(totals(&cart(&[(-1, 1, 0)]), &Config::default()).is_err());
        assert!(totals(&cart(&[(i64::MAX, 2, 0)]), &Config::default()).is_err());
    }
}
