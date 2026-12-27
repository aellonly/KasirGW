use super::*;
use serde_json::json;

fn call(s: &mut Store, cmd: &str, args: Value) -> Result<Value> {
    let req = if args.is_null() { json!({ "cmd": cmd }) } else { json!({ "cmd": cmd, "args": args }) };
    dispatch(s, serde_json::from_value(req).expect(cmd), 420)
}

fn store() -> Store {
    let mut s = Store::memory().unwrap();
    call(&mut s, "save_config", json!({"config": {"store_name": "Toko Uji", "setup_done": true}})).unwrap();
    s
}

fn product(s: &mut Store, name: &str, price: i64, stock: Option<i64>) -> i64 {
    call(s, "save_product", json!({"product": {"name": name, "price": price, "cost": price / 2, "stock": stock}}))
        .unwrap().as_i64().unwrap()
}

fn buy(s: &mut Store, req: &str, id: i64, qty: i64, total: i64, method: &str) -> Result<Value> {
    call(s, "checkout", json!({
        "request_id": req, "method": method, "paid": total + 5_000, "cashier": "Sari", "expected_total": total,
        "cart": {"lines": [{"product_id": id, "name": "", "price": 0, "qty": qty}]}
    }))
}

fn stock(s: &mut Store, id: i64) -> i64 {
    call(s, "catalog", Value::Null).unwrap()["products"].as_array().unwrap().iter()
        .find(|p| p["id"] == id).unwrap()["stock"].as_i64().unwrap()
}

fn today(s: &Store) -> String {
    s.day_hour(s.now()).0
}

#[test]
fn sale_reduces_stock_and_is_idempotent() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, Some(5));
    let a = buy(&mut s, "r1", id, 2, 20_000, "cash").unwrap();
    let b = buy(&mut s, "r1", id, 2, 20_000, "cash").unwrap();
    assert_eq!(a["id"], b["id"]);
    assert_eq!(a["change"], 5_000);
    assert!(a["no"].as_str().unwrap().ends_with("-0001"));
    assert_eq!(stock(&mut s, id), 3);
}

#[test]
fn oversell_rolls_everything_back() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, Some(1));
    let e = buy(&mut s, "r1", id, 2, 20_000, "cash").unwrap_err();
    assert_eq!(e.to_string(), "Stok Kopi tinggal 1");
    assert_eq!(stock(&mut s, id), 1);
    let d = today(&s);
    assert_eq!(call(&mut s, "report", json!({"from": d, "to": d})).unwrap()["count"], 0);
}

#[test]
fn stale_price_and_short_cash_are_rejected() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, None);
    assert!(buy(&mut s, "r1", id, 1, 9_000, "cash").is_err());
    let r = call(&mut s, "checkout", json!({
        "request_id": "r2", "method": "cash", "paid": 1, "cashier": "", "expected_total": 10_000,
        "cart": {"lines": [{"product_id": id, "name": "", "price": 0, "qty": 1}]}
    }));
    assert_eq!(r.unwrap_err().to_string(), "Uang yang diterima kurang");
}

#[test]
fn void_restores_stock_and_report() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, Some(5));
    let sale = buy(&mut s, "r1", id, 2, 20_000, "qris").unwrap();
    buy(&mut s, "r2", id, 1, 10_000, "cash").unwrap();
    call(&mut s, "void_sale", json!({"id": sale["id"], "reason": "Salah pesan"})).unwrap();
    assert!(call(&mut s, "void_sale", json!({"id": sale["id"], "reason": "lagi"})).is_err());
    assert_eq!(stock(&mut s, id), 4);
    let d = today(&s);
    let r = call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    assert_eq!((&r["total"], &r["profit"], &r["count"], &r["void_count"]),
        (&json!(10_000), &json!(5_000), &json!(1), &json!(1)));
}

#[test]
fn shift_expected_cash() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, None);
    let old = buy(&mut s, "r0", id, 1, 10_000, "cash").unwrap();
    call(&mut s, "open_shift", json!({"cashier": "Sari", "cash": 100_000})).unwrap();
    assert!(call(&mut s, "open_shift", json!({"cashier": "Sari", "cash": 1})).is_err());
    buy(&mut s, "r1", id, 3, 30_000, "cash").unwrap();
    buy(&mut s, "r2", id, 1, 10_000, "qris").unwrap();
    call(&mut s, "cash_move", json!({"amount": -5_000, "note": "Es batu"})).unwrap();
    call(&mut s, "void_sale", json!({"id": old["id"], "reason": "Retur"})).unwrap();
    let c = call(&mut s, "close_shift", json!({"counted": 114_000, "note": ""})).unwrap();
    assert_eq!((&c["expected_cash"], &c["counted_cash"], &c["other_sales"]),
        (&json!(115_000), &json!(114_000), &json!(10_000)));
    assert!(call(&mut s, "shift_now", Value::Null).unwrap().is_null());
}

#[test]
fn pin_guards_owner_commands() {
    let mut s = store();
    product(&mut s, "Kopi", 10_000, None);
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    call(&mut s, "lock", Value::Null).unwrap();
    assert!(matches!(call(&mut s, "report", json!({"from": "2026-01-01", "to": "2026-01-01"})), Err(Error::Locked)));
    assert!(call(&mut s, "catalog", Value::Null).unwrap()["products"][0]["cost"].is_null());
    for _ in 0..5 {
        assert_eq!(call(&mut s, "unlock", json!({"pin": "0000"})).unwrap_err().to_string(), "PIN salah");
    }
    assert!(call(&mut s, "unlock", json!({"pin": "1234"})).unwrap_err().to_string().contains("Terlalu banyak"));
}

#[test]
fn owner_access_expires_even_if_monotonic_clock_slept() {
    let mut s = store();
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    s.age_owner(4 * 60_000);
    assert!(call(&mut s, "shifts", Value::Null).is_ok());
    s.age_owner(5 * 60_000);
    assert!(matches!(call(&mut s, "shifts", Value::Null), Err(Error::Locked)));
    call(&mut s, "unlock", json!({"pin": "1234"})).unwrap();
    // Jam perangkat dimundurkan.
    s.age_owner(-60_000);
    assert!(matches!(call(&mut s, "shifts", Value::Null), Err(Error::Locked)));
}

#[test]
fn wrong_pin_count_survives_restart_and_newer_data_is_refused() {
    let dir = std::env::temp_dir().join(format!("kasir-pin-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("a.db");
    let mut s = Store::open(&path).unwrap();
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    for _ in 0..5 {
        call(&mut s, "unlock", json!({"pin": "0000"})).unwrap_err();
    }
    drop(s);
    let mut s = Store::open(&path).unwrap();
    assert!(call(&mut s, "unlock", json!({"pin": "1234"})).unwrap_err().to_string().contains("Terlalu banyak"));
    s.db.execute_batch("PRAGMA user_version=99").unwrap();
    drop(s);
    assert!(Store::open(&path).err().unwrap().to_string().contains("lebih baru"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn csv_handles_excel_quirks_and_round_trips() {
    let mut s = store();
    let r = call(&mut s, "import_products", json!({"text":
        "nama;harga;barcode;stok\nBeras;60000;;1.000\nGula;15000;8,99E+12;5\nTeh;5000;;banyak\n=Aneh;1000;;-2\n"})).unwrap();
    assert_eq!((&r["added"], r["skipped"].as_array().unwrap().len()), (&json!(2), 2));
    let csv = s.export_products().unwrap();
    assert!(csv.contains("'=Aneh"));
    let r = call(&mut s, "import_products", json!({ "text": csv })).unwrap();
    assert_eq!((&r["added"], &r["updated"]), (&json!(0), &json!(2)));
    let c = s.catalog().unwrap().products;
    assert_eq!(c.iter().find(|p| p.name == "Beras").unwrap().stock, Some(1_000));
    assert_eq!(c.iter().find(|p| p.name == "=Aneh").unwrap().stock, Some(-2));
}

#[test]
fn csv_import_updates_without_erasing() {
    let mut s = store();
    let r = call(&mut s, "import_products", json!({"text": "\u{feff}Nama;Harga;Modal;Kategori;Barcode;Stok\nKopi;15.000;7000;Minuman;899;10\nTeh;x;;;;\n"})).unwrap();
    assert_eq!((&r["added"], r["skipped"].as_array().unwrap().len()), (&json!(1), 1));
    let r = call(&mut s, "import_products", json!({"text": "nama,harga\nkopi,16000\n"})).unwrap();
    assert_eq!(r["updated"], 1);
    let p = call(&mut s, "catalog", Value::Null).unwrap()["products"][0].clone();
    assert_eq!((&p["price"], &p["cost"], &p["stock"], &p["barcode"]), (&json!(16_000), &json!(7_000), &json!(10), &json!("899")));
}

#[test]
fn duplicate_barcode_is_explained() {
    let mut s = store();
    call(&mut s, "save_product", json!({"product": {"name": "A", "price": 1, "barcode": "1"}})).unwrap();
    let e = call(&mut s, "save_product", json!({"product": {"name": "B", "price": 1, "barcode": "1"}})).unwrap_err();
    assert_eq!(e.to_string(), "Barcode 1 sudah dipakai A");
}

#[test]
fn held_cart_round_trip() {
    let mut s = store();
    call(&mut s, "hold", json!({"label": "Meja 4", "cart": {"lines": [{"product_id": null, "name": "X", "price": 5, "qty": 1}]}})).unwrap();
    let id = call(&mut s, "held_list", Value::Null).unwrap()[0]["id"].clone();
    assert_eq!(call(&mut s, "take_held", json!({"id": id})).unwrap()["lines"][0]["name"], "X");
    assert!(call(&mut s, "take_held", json!({"id": id})).is_err());
}

#[test]
fn receipt_fits_paper() {
    let mut s = store();
    let id = product(&mut s, "Nasi goreng spesial dengan telur mata sapi dan kerupuk", 1_250_000, None);
    let sale = buy(&mut s, "r1", id, 12, 15_000_000, "cash").unwrap();
    let sale = s.sale(sale["id"].as_i64().unwrap()).unwrap();
    for paper in [58, 80] {
        let mut cfg = s.config().clone();
        cfg.printer.paper = paper;
        cfg.store_address = "Jalanyangsangatpanjangsekalitanpaspasisamasekali nomor 1".into();
        let l = receipt::lines(&sale, &cfg);
        assert!(l.iter().all(|x| x.chars().count() <= cfg.columns()), "{l:#?}");
        assert!(l.iter().any(|x| x.starts_with("TOTAL") && x.ends_with("Rp 15.000.000")));
        assert!(receipt::escpos(&l, &cfg, true).starts_with(&[0x1b, b'@', 0x1b, b'p']));
    }
}

#[test]
fn backup_and_restore() {
    let dir = std::env::temp_dir().join(format!("kasir-uji-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut s = store();
    product(&mut s, "Kopi", 10_000, Some(5));
    s.backup_to(&dir.join("a.kasir")).unwrap();
    let mut t = Store::open(dir.join("b.db")).unwrap();
    std::fs::write(dir.join("rusak"), b"bukan database").unwrap();
    assert!(t.restore_from(&dir.join("rusak")).is_err());
    t.restore_from(&dir.join("a.kasir")).unwrap();
    assert_eq!(t.config().store_name, "Toko Uji");
    assert_eq!(t.catalog().unwrap().products.len(), 1);
    drop(t);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn stays_fast_with_many_rows() {
    let mut s = store();
    let mut csv = String::from("nama,harga,stok\n");
    for i in 0..5_000 {
        csv += &format!("Produk {i},{},100\n", 1_000 + i);
    }
    let t = std::time::Instant::now();
    call(&mut s, "import_products", json!({ "text": csv })).unwrap();
    call(&mut s, "catalog", Value::Null).unwrap();
    assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
}
