//! Harga jual: varian dan tambahan, harga grosir, serta promo.

use crate::error::{fail, Error, Result};
use crate::pricing::Cart;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const MAX_PRICE: i64 = 1_000_000_000;

/// Satu kelompok pilihan, misalnya "Ukuran" atau "Tambahan".
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct OptionGroup {
    pub name: String,
    /// Harus memilih minimal satu.
    #[serde(default)]
    pub required: bool,
    /// Boleh memilih lebih dari satu.
    #[serde(default)]
    pub multi: bool,
    pub items: Vec<OptionItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct OptionItem {
    pub name: String,
    /// Ditambahkan ke harga produk.
    #[serde(default)]
    pub price: i64,
}

/// Pilihan pembeli pada satu baris pesanan.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Choice {
    pub group: String,
    pub name: String,
}

/// Harga satuan jika membeli sedikitnya `qty`.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Tier {
    pub qty: i64,
    pub price: i64,
}

/// Tanggal kosong berarti tanpa batas.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Promo {
    pub price: Option<i64>,
    pub from: Option<String>,
    pub to: Option<String>,
}

impl Promo {
    pub fn active(&self, today: &str) -> Option<i64> {
        self.price.filter(|_| {
            self.from.as_deref().is_none_or(|d| d <= today) && self.to.as_deref().is_none_or(|d| today <= d)
        })
    }

    pub(crate) fn clean(mut self) -> Result<Self> {
        let Some(price) = self.price else { return Ok(Self::default()) };
        if !(0..=MAX_PRICE).contains(&price) {
            return fail("Harga promo tidak wajar");
        }
        for d in [&mut self.from, &mut self.to] {
            *d = d.take().filter(|d| !d.is_empty());
            if d.as_deref().is_some_and(|d| d.len() != 10 || chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_err()) {
                return fail("Tanggal promo belum benar");
            }
        }
        if matches!((&self.from, &self.to), (Some(a), Some(b)) if a > b) {
            return fail("Tanggal akhir promo lebih awal dari tanggal mulainya");
        }
        Ok(self)
    }
}

pub(crate) fn clean_groups(groups: Vec<OptionGroup>) -> Result<Vec<OptionGroup>> {
    let mut seen = HashSet::new();
    let mut out = vec![];
    for mut g in groups {
        g.name = g.name.trim().to_string();
        g.items.iter_mut().for_each(|i| i.name = i.name.trim().to_string());
        g.items.retain(|i| !i.name.is_empty());
        if g.name.is_empty() && g.items.is_empty() {
            continue;
        }
        if g.name.is_empty() {
            return fail("Beri nama untuk kelompok pilihannya, misalnya Ukuran");
        }
        if g.items.is_empty() {
            return fail(format!("{} belum punya pilihan", g.name));
        }
        if !seen.insert(g.name.to_lowercase()) {
            return fail(format!("Ada dua kelompok bernama {}", g.name));
        }
        let mut names = HashSet::new();
        for i in &g.items {
            if !names.insert(i.name.to_lowercase()) {
                return fail(format!("{} tertulis dua kali di {}", i.name, g.name));
            }
            if !(0..=MAX_PRICE).contains(&i.price) {
                return fail(format!("Harga {} tidak wajar", i.name));
            }
        }
        out.push(g);
    }
    if out.len() > 10 || out.iter().any(|g| g.items.len() > 40) {
        return fail("Pilihannya terlalu banyak");
    }
    Ok(out)
}

pub(crate) fn clean_tiers(mut tiers: Vec<Tier>) -> Result<Vec<Tier>> {
    tiers.retain(|t| t.qty != 0 || t.price != 0);
    if tiers.iter().any(|t| t.qty < 2 || t.qty > crate::pricing::MAX_QTY || !(1..=MAX_PRICE).contains(&t.price)) {
        return fail("Harga grosir perlu jumlah minimal 2 dan harga satuannya");
    }
    tiers.sort_by_key(|t| t.qty);
    if tiers.windows(2).any(|w| w[0].qty == w[1].qty) {
        return fail("Ada dua harga grosir untuk jumlah yang sama");
    }
    Ok(tiers)
}

/// Tambahan harga dari pilihan pembeli. Pilihan yang sudah tidak ada ditolak.
fn extras(product: &str, groups: &[OptionGroup], choices: &[Choice]) -> Result<i64> {
    let mut sum = 0;
    let changed = || Error::User(format!("Pilihan {product} sudah berubah. Hapus dari pesanan, lalu masukkan lagi"));
    for (n, c) in choices.iter().enumerate() {
        if choices[..n].contains(c) {
            return Err(changed());
        }
        let g = groups.iter().find(|g| g.name == c.group).ok_or_else(changed)?;
        sum += g.items.iter().find(|i| i.name == c.name).ok_or_else(changed)?.price;
    }
    for g in groups {
        let n = choices.iter().filter(|c| c.group == g.name).count();
        if g.required && n == 0 {
            return fail(format!("Pilih {} untuk {product}", g.name));
        }
        if !g.multi && n > 1 {
            return Err(changed());
        }
    }
    Ok(sum)
}

/// Mengisi nama dan harga setiap baris dari database. Hasilnya modal dan tanda hitung stok tiap baris.
pub(crate) fn reprice(db: &Connection, cart: &mut Cart, today: &str) -> Result<Vec<(i64, bool)>> {
    // Varian yang berbeda dari produk yang sama tetap dihitung bersama untuk harga grosir.
    let mut count: HashMap<i64, i64> = HashMap::new();
    for l in &cart.lines {
        if let Some(id) = l.product_id {
            let n = count.entry(id).or_default();
            *n = n.saturating_add(l.qty);
        }
    }
    let mut out = Vec::with_capacity(cart.lines.len());
    for l in &mut cart.lines {
        let Some(id) = l.product_id else {
            if l.name.trim().is_empty() {
                l.name = "Barang lain".into();
            }
            l.choices.clear();
            out.push((0, false));
            continue;
        };
        type Found = (String, i64, i64, bool, String, String, Promo);
        let (name, price, cost, tracked, options, tiers, promo): Found = db
            .prepare_cached(
                "SELECT name,price,cost,stock IS NOT NULL,options,tiers,promo_price,promo_from,promo_to
                 FROM products WHERE id=? AND deleted=0",
            )?
            .query_row([id], |r| {
                Ok((
                    r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?,
                    Promo { price: r.get(6)?, from: r.get(7)?, to: r.get(8)? },
                ))
            })
            .optional()?
            .ok_or_else(|| Error::User(format!("{} sudah tidak dijual", l.name)))?;
        let mut unit = promo.active(today).map_or(price, |p| p.min(price));
        let tiers: Vec<Tier> = serde_json::from_str(&tiers)?;
        if let Some(t) = tiers.iter().rfind(|t| t.qty <= count[&id]) {
            unit = unit.min(t.price);
        }
        l.price = unit + extras(&name, &serde_json::from_str::<Vec<OptionGroup>>(&options)?, &l.choices)?;
        l.name = name;
        out.push((cost, tracked));
    }
    Ok(out)
}

pub(crate) fn choice_text(choices: &[Choice]) -> String {
    choices.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(", ")
}
