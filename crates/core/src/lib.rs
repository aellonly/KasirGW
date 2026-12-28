//! Inti aplikasi kasir. Tidak bergantung pada Tauri, jadi bisa diuji langsung
//! di komputer dan dipakai lewat server pengembangan (`examples/dev_server.rs`).

pub mod config;
pub mod error;
pub mod pricing;
pub mod receipt;
pub mod store;
mod backups;
mod customers;
mod money;
mod options;
mod products;
mod reports;
mod sales;
mod shifts;
mod stock;

use error::Result;
use pricing::Cart;
use serde::Deserialize;
use serde_json::{json, Value};
pub use error::Error;
pub use store::{Store, BACKUP_DIR};

/// Semua perintah yang bisa dipanggil tampilan.
#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", content = "args", rename_all = "snake_case")]
pub enum Request {
    Boot,
    SaveConfig { config: Box<config::Config> },
    SetPin { pin: Option<String> },
    Unlock { pin: String },
    Lock,
    SetAsset { key: String, data: Option<String> },
    Reset,

    Catalog,
    SaveProduct { product: products::ProductInput, photo: Option<String> },
    DeleteProduct { id: i64 },
    AdjustStock { id: i64, delta: i64, reason: String },
    StockHistory { id: i64 },
    StockIn { items: Vec<stock::StockIn>, note: String },
    StockCount { items: Vec<stock::Counted> },
    BulkPrice { category_id: Option<i64>, bp: i64, amount: i64, round: i64, dry: bool },
    SaveCategory { id: Option<i64>, name: String },
    DeleteCategory { id: i64 },
    ImportProducts { text: String },
    SampleProducts,

    Quote { cart: Cart },
    Checkout(sales::Checkout),
    Sales { from: String, to: String, query: String, limit: i64, offset: i64 },
    Sale { id: i64 },
    VoidSale { id: i64, reason: String },
    Receipt { id: i64 },
    Hold { label: String, cart: Cart },
    HeldList,
    TakeHeld { id: i64 },

    Customers,
    CustomerSales { name: String },
    SaveCustomer { old: Option<String>, name: String, phone: String, note: String },
    DeleteCustomer { name: String },

    Debts,
    DebtHistory { customer: String },
    PayDebt { customer: String, amount: i64, method: String },
    UndoDebtPayment { id: i64 },

    Expenses { from: String, to: String },
    AddExpense { day: String, amount: i64, category: String, note: String, from_drawer: bool },
    DeleteExpense { id: i64 },

    OpenShift { cashier: String, cash: i64 },
    CashMove { amount: i64, note: String },
    ShiftNow,
    CloseShift { counted: i64, note: String },
    Shifts { day: Option<String> },

    Report { from: String, to: String },
    Calendar { from: String, to: String },
}

impl Request {
    /// Perintah yang hanya boleh dijalankan pemilik jika PIN dipasang.
    fn owner_only(&self, cfg: &config::Config) -> bool {
        use Request::*;
        if matches!(self, VoidSale { .. }) && cfg.staff_void {
            return false;
        }
        matches!(
            self,
            SaveConfig { .. } | SetPin { .. } | SetAsset { .. } | Reset | SaveProduct { .. }
                | DeleteProduct { .. } | AdjustStock { .. } | StockHistory { .. }
                | SaveCategory { .. } | DeleteCategory { .. } | ImportProducts { .. }
                | SampleProducts | VoidSale { .. } | Shifts { .. } | Report { .. }
                | Calendar { .. } | Expenses { .. } | AddExpense { .. } | DeleteExpense { .. } | UndoDebtPayment { .. }
                | StockIn { .. } | StockCount { .. } | BulkPrice { .. } | DeleteCustomer { .. }
        )
    }
}

/// `tz_min`: selisih zona waktu HP dari UTC dalam menit, misalnya WIB = 420.
pub fn dispatch(s: &mut Store, req: Request, tz_min: i32) -> Result<Value> {
    use Request::*;
    s.set_timezone(tz_min);
    if req.owner_only(s.config()) {
        s.require_owner()?;
    }
    Ok(match req {
        Boot => json!({
            "config": s.config(),
            "has_pin": s.has_pin()?,
            "unlocked": s.is_owner()?,
            "qris_ver": s.asset_version("qris")?,
            "logo_ver": s.asset_version("logo")?,
            "shift": s.shift_now()?,
        }),
        SaveConfig { config } => json!(s.save_config(*config)?),
        SetPin { pin } => json!(s.set_pin(pin)?),
        Unlock { pin } => json!(s.unlock(&pin)?),
        Lock => json!(s.lock()),
        SetAsset { key, data } => json!(s.set_asset(&key, data)?),
        Reset => json!(s.reset()?),

        Catalog => json!(s.catalog()?),
        SaveProduct { product, photo } => json!(s.save_product(product, photo)?),
        DeleteProduct { id } => json!(s.delete_product(id)?),
        AdjustStock { id, delta, reason } => json!(s.adjust_stock(id, delta, &reason)?),
        StockHistory { id } => json!(s.stock_history(id)?),
        SaveCategory { id, name } => json!(s.save_category(id, &name)?),
        DeleteCategory { id } => json!(s.delete_category(id)?),
        ImportProducts { text } => json!(s.import_products(&text)?),
        SampleProducts => json!(s.sample_products()?),

        Quote { cart } => json!(s.quote(cart)?),
        Checkout(c) => json!(s.checkout(c)?),
        Sales { from, to, query, limit, offset } => json!(s.sales(&from, &to, &query, limit, offset)?),
        Sale { id } => json!(s.sale(id)?),
        VoidSale { id, reason } => json!(s.void_sale(id, &reason)?),
        Receipt { id } => json!(receipt::text(&s.sale(id)?, s.config())),
        Hold { label, cart } => json!(s.hold(&label, &cart)?),
        HeldList => json!(s.held()?),
        TakeHeld { id } => json!(s.take_held(id)?),

        StockIn { items, note } => json!(s.stock_in(&items, &note)?),
        StockCount { items } => json!(s.stock_count(&items)?),
        BulkPrice { category_id, bp, amount, round, dry } => json!(s.bulk_price(category_id, bp, amount, round, dry)?),

        Customers => json!(s.customers()?),
        CustomerSales { name } => json!(s.customer_sales(&name)?),
        SaveCustomer { old, name, phone, note } => json!(s.save_customer(old.as_deref(), &name, &phone, &note)?),
        DeleteCustomer { name } => json!(s.delete_customer(&name)?),

        Debts => json!(s.debts()?),
        DebtHistory { customer } => json!(s.debt_history(&customer)?),
        PayDebt { customer, amount, method } => json!(s.pay_debt(&customer, amount, &method)?),
        UndoDebtPayment { id } => json!(s.undo_debt_payment(id)?),

        Expenses { from, to } => json!(s.expenses(&from, &to)?),
        AddExpense { day, amount, category, note, from_drawer } => json!(s.add_expense(&day, amount, &category, &note, from_drawer)?),
        DeleteExpense { id } => json!(s.delete_expense(id)?),

        OpenShift { cashier, cash } => json!(s.open_shift(&cashier, cash)?),
        CashMove { amount, note } => json!(s.cash_move(amount, &note)?),
        ShiftNow => json!(s.shift_now()?),
        CloseShift { counted, note } => json!(s.close_shift(counted, &note)?),
        Shifts { day } => json!(s.shifts(day.as_deref())?),

        Report { from, to } => json!(s.report(&from, &to)?),
        Calendar { from, to } => json!(s.calendar(&from, &to)?),
    })
}

#[cfg(test)]
mod tests;
