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
fn calendar_and_day_details_follow_local_dates() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, None);
    call(&mut s, "open_shift", json!({"cashier": "Sari", "cash": 0})).unwrap();
    for (i, qty) in [1, 2, 3, 4].into_iter().enumerate() {
        buy(&mut s, &format!("r{i}"), id, qty, qty * 10_000, "cash").unwrap();
    }
    let voided = call(&mut s, "sales", json!({"from": "0000", "to": "9999", "query": "", "limit": 9, "offset": 0})).unwrap()["rows"][0]["id"].clone();
    call(&mut s, "void_sale", json!({"id": voided, "reason": "Salah"})).unwrap();
    call(&mut s, "cash_move", json!({"amount": -5_000, "note": "Es batu"})).unwrap();
    call(&mut s, "cash_move", json!({"amount": 2_000, "note": "Receh"})).unwrap();
    call(&mut s, "close_shift", json!({"counted": 0, "note": ""})).unwrap();
    // Dua transaksi pada 30 November, satu pada 1 Desember.
    s.db.execute_batch("UPDATE sales SET day='2026-11-30' WHERE id<3; UPDATE sales SET day='2026-12-01' WHERE id>2").unwrap();
    // 1 Desember 00.30 dan 23.30 WIB. Keduanya masih tanggal 1, walau di UTC berbeda hari.
    let at = |day: u32, h: u32, m: u32| chrono::NaiveDate::from_ymd_opt(2026, 12, day).unwrap().and_hms_opt(h, m, 0).unwrap().and_utc().timestamp_millis() - 7 * 3_600_000;
    s.db.execute("UPDATE cash_moves SET at=? WHERE amount<0", [at(1, 0, 30)]).unwrap();
    s.db.execute("UPDATE cash_moves SET at=? WHERE amount>0", [at(1, 23, 30)]).unwrap();
    s.db.execute("UPDATE shifts SET opened_at=?, closed_at=?", [at(1, 22, 0), at(2, 1, 0)]).unwrap();

    let c = call(&mut s, "calendar", json!({"from": "2026-12-01", "to": "2026-12-31"})).unwrap();
    assert_eq!(c["days"], json!([{"day": "2026-12-01", "total": 30_000, "profit": 15_000, "count": 1}]));
    assert_eq!(c["first"], "2026-11-30");

    let mut day = |d: &str| call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    let r = day("2026-12-01");
    assert_eq!((&r["total"], &r["cash_in"], &r["cash_out"]), (&json!(30_000), &json!(2_000), &json!(5_000)));
    assert_eq!(r["moves"].as_array().unwrap().len(), 2);
    assert_eq!((&day("2026-11-30")["total"], &day("2026-11-30")["cash_out"]), (&json!(30_000), &json!(0)));
    assert!(day("2026-12-02")["moves"].as_array().unwrap().is_empty());

    // Kas yang melewati tengah malam muncul di kedua tanggal.
    let mut shifts = |d: Value| call(&mut s, "shifts", json!({ "day": d })).unwrap().as_array().unwrap().len();
    assert_eq!([shifts(json!("2026-11-30")), shifts(json!("2026-12-01")), shifts(json!("2026-12-02")), shifts(json!("2026-12-03")), shifts(Value::Null)], [0, 1, 1, 0, 1]);
    assert!(call(&mut s, "report", json!({"from": "kemarin", "to": "kemarin"})).is_err());
}

fn enable_debt(s: &mut Store) {
    let mut c = serde_json::to_value(s.config()).unwrap();
    for m in c["methods"].as_array_mut().unwrap() {
        m["enabled"] = json!(true);
    }
    call(s, "save_config", json!({ "config": c })).unwrap();
}

#[test]
fn debt_is_tracked_until_paid() {
    let mut s = store();
    enable_debt(&mut s);
    let id = product(&mut s, "Kopi", 10_000, None);
    let bon = |s: &mut Store, req: &str, who: &str, qty: i64| call(s, "checkout", json!({
        "request_id": req, "method": "debt", "paid": 0, "cashier": "", "expected_total": qty * 10_000,
        "cart": {"customer": who, "lines": [{"product_id": id, "name": "", "price": 0, "qty": qty}]}
    }));
    assert!(bon(&mut s, "a", " ", 1).unwrap_err().to_string().contains("nama pelanggan"));
    let a = bon(&mut s, "a", "Budi", 3).unwrap();
    assert_eq!((&a["paid"], &a["change"]), (&json!(0), &json!(0)));
    assert!(call(&mut s, "receipt", json!({"id": a["id"]})).unwrap().as_str().unwrap().contains("Belum dibayar"));
    let b = bon(&mut s, "b", "budi ", 2).unwrap();
    let debts = |s: &mut Store| call(s, "debts", Value::Null).unwrap();
    assert_eq!((debts(&mut s).as_array().unwrap().len(), debts(&mut s)[0]["balance"].clone()), (1, json!(50_000)));

    call(&mut s, "open_shift", json!({"cashier": "", "cash": 0})).unwrap();
    let pay = |s: &mut Store, n: i64, m: &str| call(s, "pay_debt", json!({"customer": "BUDI", "amount": n, "method": m}));
    assert!(pay(&mut s, 50_001, "cash").is_err());
    assert!(pay(&mut s, 0, "cash").is_err());
    assert!(pay(&mut s, 1_000, "debt").is_err());
    assert_eq!(pay(&mut s, 20_000, "cash").unwrap(), 30_000);
    assert_eq!(pay(&mut s, 5_000, "qris").unwrap(), 25_000);
    // Hanya uang tunai yang masuk laci.
    assert_eq!(call(&mut s, "shift_now", Value::Null).unwrap()["expected_cash"], 20_000);
    let d = today(&s);
    let r = call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    assert_eq!((&r["total"], &r["debt"], &r["debt_paid"]), (&json!(50_000), &json!(50_000), &json!(25_000)));

    let h = call(&mut s, "debt_history", json!({"customer": "budi"})).unwrap();
    assert_eq!(h.as_array().unwrap().len(), 4);
    let cash = h.as_array().unwrap().iter().find(|e| e["amount"] == -20_000).unwrap()["payment_id"].clone();
    call(&mut s, "undo_debt_payment", json!({"id": cash})).unwrap();
    assert!(call(&mut s, "undo_debt_payment", json!({"id": cash})).is_err());
    assert_eq!(call(&mut s, "shift_now", Value::Null).unwrap()["expected_cash"], 0);
    // Membatalkan penjualan bon mengurangi bonnya, tanpa mengambil uang dari laci.
    call(&mut s, "void_sale", json!({"id": b["id"], "reason": "Salah"})).unwrap();
    assert_eq!(debts(&mut s)[0]["balance"], 25_000);
    assert_eq!(call(&mut s, "shift_now", Value::Null).unwrap()["expected_cash"], 0);
    assert_eq!(pay(&mut s, 25_000, "qris").unwrap(), 0);
    assert!(debts(&mut s).as_array().unwrap().is_empty());
}

#[test]
fn expenses_reduce_profit_and_drawer() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, None);
    buy(&mut s, "r", id, 1, 10_000, "cash").unwrap();
    let d = today(&s);
    let add = |s: &mut Store, day: &str, amount: i64, drawer: bool| call(s, "add_expense",
        json!({"day": day, "amount": amount, "category": "Listrik", "note": "", "from_drawer": drawer}));
    assert!(add(&mut s, &d, 1_000, true).unwrap_err().to_string().contains("Buka kas"));
    call(&mut s, "open_shift", json!({"cashier": "", "cash": 50_000})).unwrap();
    let e = add(&mut s, &d, 3_000, true).unwrap();
    add(&mut s, "2020-01-31", 7_000, false).unwrap();
    for bad in ["9999-01-01", "31-01-2020", "2020-02-31", ""] {
        assert!(add(&mut s, bad, 1_000, false).is_err(), "{bad}");
    }
    assert!(add(&mut s, &d, -5, false).is_err());
    let r = call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    assert_eq!((&r["expenses"], &r["profit"], &r["cash_out"]), (&json!(3_000), &json!(5_000), &json!(3_000)));
    assert_eq!(call(&mut s, "shift_now", Value::Null).unwrap()["expected_cash"], 47_000);
    call(&mut s, "delete_expense", json!({ "id": e })).unwrap();
    assert_eq!(call(&mut s, "shift_now", Value::Null).unwrap()["expected_cash"], 50_000);
    assert_eq!(call(&mut s, "expenses", json!({"from": "2020-01-01", "to": d})).unwrap().as_array().unwrap().len(), 1);
}

#[test]
fn report_compares_and_catalog_sorts_by_sold() {
    let mut s = store();
    let a = product(&mut s, "Air", 3_000, None);
    let b = product(&mut s, "Bakso", 10_000, None);
    let c = product(&mut s, "Ceker", 1_000, None);
    buy(&mut s, "1", c, 5, 5_000, "cash").unwrap();
    buy(&mut s, "2", a, 1, 3_000, "cash").unwrap();
    let day = |s: &Store, n: i64| s.day_hour(s.now() - n * 86_400_000).0;
    let (d0, d1, d7) = (day(&s, 0), day(&s, 1), day(&s, 7));
    s.db.execute("UPDATE sales SET day=?", [&d1]).unwrap();
    buy(&mut s, "3", b, 9, 90_000, "cash").unwrap();
    s.db.execute("UPDATE sales SET cashier='Budi' WHERE day=?", [&d1]).unwrap();
    let r = call(&mut s, "report", json!({"from": d0, "to": d0})).unwrap();
    assert_eq!((&r["total"], &r["previous"]), (&json!(90_000), &json!(8_000)));
    assert!(r["cashiers"].as_array().unwrap().is_empty());
    let r = call(&mut s, "report", json!({"from": d1, "to": d0})).unwrap();
    assert_eq!((&r["previous"], &r["cashiers"][0]["name"], &r["cashiers"][1]["total"]), (&json!(0), &json!("Sari"), &json!(8_000)));
    // Rentang tujuh hari tepat sebelum hari ini mencakup kemarin.
    let r = call(&mut s, "report", json!({"from": d0, "to": d0})).unwrap();
    assert!(r["previous"].as_i64() > Some(0) && d7 < d1);
    let mut names = |sort: &str| -> Vec<String> {
        call(&mut s, "save_config", json!({"config": {"store_name": "T", "product_sort": sort}})).unwrap();
        call(&mut s, "catalog", Value::Null).unwrap()["products"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap().into()).collect()
    };
    assert_eq!(names("name"), ["Air", "Bakso", "Ceker"]);
    assert_eq!(names("price"), ["Ceker", "Air", "Bakso"]);
    // Penjualan hari ini belum mengubah urutan.
    assert_eq!(names("sold"), ["Ceker", "Air", "Bakso"]);
}

#[test]
fn data_from_before_1_3_is_upgraded() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute_batch("PRAGMA user_version=1;
        INSERT INTO products(name,price) VALUES ('Kopi',5000);").unwrap();
    db.execute("INSERT INTO settings(key,value) VALUES ('config',?)",
        [r#"{"store_name":"Lama","theme":"dark","methods":[{"id":"cash","name":"Tunai","kind":"cash","enabled":true}]}"#]).unwrap();
    let mut s = Store::init(db).unwrap();
    assert_eq!((s.config().store_name.as_str(), s.config().theme.as_str(), s.config().palette.as_str()), ("Lama", "dark", "kasir"));
    assert_eq!(s.catalog().unwrap().products.len(), 1);
    assert!(s.config().methods.iter().any(|m| m.kind == "debt" && !m.enabled));
    assert!(call(&mut s, "debts", Value::Null).unwrap().as_array().unwrap().is_empty());
}

#[test]
fn pin_guards_owner_commands() {
    let mut s = store();
    product(&mut s, "Kopi", 10_000, None);
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    call(&mut s, "lock", Value::Null).unwrap();
    assert!(matches!(call(&mut s, "report", json!({"from": "2026-01-01", "to": "2026-01-01"})), Err(Error::Locked)));
    assert!(matches!(call(&mut s, "calendar", json!({"from": "2026-01-01", "to": "2026-01-31"})), Err(Error::Locked)));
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
    assert!(call(&mut s, "shifts", json!({"day": null})).is_ok());
    s.age_owner(5 * 60_000);
    assert!(matches!(call(&mut s, "shifts", json!({"day": null})), Err(Error::Locked)));
    call(&mut s, "unlock", json!({"pin": "1234"})).unwrap();
    // Jam perangkat dimundurkan.
    s.age_owner(-60_000);
    assert!(matches!(call(&mut s, "shifts", json!({"day": null})), Err(Error::Locked)));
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
        assert!(receipt::job(&sale, &cfg, 1, false, true).starts_with(&[0x1b, b'@', 0x1b, b'p']));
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

// ---- 2.0.0

fn quote(s: &mut Store, lines: Value) -> Result<Value> {
    call(s, "quote", json!({"cart": {"lines": lines}}))
}

fn line(id: i64, qty: i64, choices: &[(&str, &str)]) -> Value {
    let c: Vec<Value> = choices.iter().map(|(g, n)| json!({"group": g, "name": n})).collect();
    json!({"product_id": id, "name": "", "price": 0, "qty": qty, "choices": c})
}

fn pay(s: &mut Store, req: &str, cart: Value, method: &str, total: i64, split: i64) -> Result<Value> {
    call(s, "checkout", json!({"request_id": req, "method": method, "paid": total, "cashier": "", "expected_total": total, "split_cash": split, "cart": cart}))
}

#[test]
fn variants_change_price_and_are_validated() {
    let mut s = store();
    let id = call(&mut s, "save_product", json!({"product": {"name": "Es kopi", "price": 10_000, "stock": 5, "options": [
        {"name": "Ukuran", "required": true, "items": [{"name": "Kecil"}, {"name": "Besar", "price": 4_000}]},
        {"name": "Tambahan", "multi": true, "items": [{"name": "Boba", "price": 3_000}, {"name": "Keju", "price": 2_000}]}
    ]}})).unwrap().as_i64().unwrap();
    assert_eq!(quote(&mut s, json!([line(id, 1, &[])])).unwrap_err().to_string(), "Pilih Ukuran untuk Es kopi");
    assert!(quote(&mut s, json!([line(id, 1, &[("Ukuran", "Kecil"), ("Ukuran", "Besar")])])).is_err());
    assert!(quote(&mut s, json!([line(id, 1, &[("Ukuran", "Jumbo")])])).is_err());
    assert!(quote(&mut s, json!([line(id, 1, &[("Ukuran", "Besar"), ("Tambahan", "Boba"), ("Tambahan", "Boba")])])).is_err());
    let lines = json!([line(id, 2, &[("Ukuran", "Besar"), ("Tambahan", "Boba"), ("Tambahan", "Keju")]), line(id, 1, &[("Ukuran", "Kecil")])]);
    let q = quote(&mut s, lines.clone()).unwrap();
    assert_eq!((&q["prices"], &q["total"]), (&json!([19_000, 10_000]), &json!(48_000)));
    let sale = pay(&mut s, "r1", json!({"lines": lines}), "qris", 48_000, 0).unwrap();
    assert_eq!(stock(&mut s, id), 2);
    let text = call(&mut s, "receipt", json!({"id": sale["id"]})).unwrap();
    assert!(text.as_str().unwrap().contains("Besar, Boba, Keju"), "{text}");
    let d = today(&s);
    assert!(s.export_sales(&d, &d).unwrap().contains("Besar, Boba, Keju"));
    // Stok varian dihitung bersama, dan simpan tanpa `options` tidak menghapus varian.
    assert!(pay(&mut s, "r2", json!({"lines": [line(id, 2, &[("Ukuran", "Kecil")]), line(id, 1, &[("Ukuran", "Besar")])]}), "qris", 34_000, 0).is_err());
    call(&mut s, "import_products", json!({"text": "nama,harga\nEs kopi,11000"})).unwrap();
    assert_eq!(s.catalog().unwrap().products[0].options.len(), 2);
    assert!(call(&mut s, "save_product", json!({"product": {"name": "X", "price": 1, "options": [{"name": "Rasa", "items": []}]}})).is_err());
}

#[test]
fn tiers_and_promo_use_the_lowest_price() {
    let mut s = store();
    let d = today(&s);
    let id = call(&mut s, "save_product", json!({"product": {"name": "Teh", "price": 5_000,
        "tiers": [{"qty": 12, "price": 4_000}, {"qty": 6, "price": 4_500}]}})).unwrap().as_i64().unwrap();
    for (qty, price) in [(5, 5_000), (6, 4_500), (11, 4_500), (12, 4_000)] {
        assert_eq!(quote(&mut s, json!([line(id, qty, &[])])).unwrap()["prices"][0], price, "{qty}");
    }
    let mut save = |from: Value, to: Value| call(&mut s, "save_product", json!({"product": {"id": id, "name": "Teh", "price": 5_000, "promo": {"price": 4_200, "from": from, "to": to}}}));
    assert!(save(json!("2026-02-02"), json!("2026-02-01")).is_err());
    assert!(save(json!("besok"), Value::Null).is_err());
    save(json!("2000-01-01"), json!("2000-01-31")).unwrap();
    assert_eq!(s.catalog().unwrap().products[0].now_price, 5_000);
    call(&mut s, "save_product", json!({"product": {"id": id, "name": "Teh", "price": 5_000, "promo": {"price": 4_200, "from": d, "to": d}}})).unwrap();
    assert_eq!(s.catalog().unwrap().products[0].now_price, 4_200);
    assert_eq!(quote(&mut s, json!([line(id, 6, &[])])).unwrap()["prices"][0], 4_200);
    assert_eq!(quote(&mut s, json!([line(id, 12, &[])])).unwrap()["prices"][0], 4_000);
    // Promo bisa dilepas lagi.
    call(&mut s, "save_product", json!({"product": {"id": id, "name": "Teh", "price": 5_000, "promo": {}}})).unwrap();
    assert_eq!(s.catalog().unwrap().products[0].now_price, 5_000);
}

#[test]
fn split_payment_counts_cash_once() {
    let mut s = store();
    enable_debt(&mut s);
    let id = product(&mut s, "Kopi", 10_000, None);
    call(&mut s, "open_shift", json!({"cashier": "", "cash": 0})).unwrap();
    let cart = json!({"lines": [line(id, 5, &[])], "customer": "Budi"});
    assert!(pay(&mut s, "x", cart.clone(), "qris", 50_000, 50_000).is_err());
    assert!(pay(&mut s, "x", cart.clone(), "cash", 50_000, 1).is_err());
    let a = pay(&mut s, "r1", cart.clone(), "qris", 50_000, 20_000).unwrap();
    assert_eq!(a["method"], "Tunai + QRIS");
    pay(&mut s, "r2", cart, "debt", 50_000, 10_000).unwrap();
    let sh = call(&mut s, "shift_now", Value::Null).unwrap();
    assert_eq!((&sh["cash_sales"], &sh["other_sales"], &sh["expected_cash"]), (&json!(30_000), &json!(70_000), &json!(30_000)));
    assert_eq!(call(&mut s, "debts", Value::Null).unwrap()[0]["balance"], 40_000);
    let d = today(&s);
    let r = call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    assert_eq!((&r["total"], &r["debt"]), (&json!(100_000), &json!(40_000)));
    let m: i64 = r["methods"].as_array().unwrap().iter().map(|m| m["total"].as_i64().unwrap()).sum();
    assert_eq!(m, 100_000);
    assert_eq!(r["methods"].as_array().unwrap().iter().find(|m| m["name"] == "Tunai").unwrap()["total"], 30_000);
    let text = call(&mut s, "receipt", json!({"id": a["id"]})).unwrap();
    assert!(text.as_str().unwrap().contains("20.000") && text.as_str().unwrap().contains("30.000"));
    // Membatalkan di kas berikutnya hanya mengeluarkan bagian tunainya.
    call(&mut s, "close_shift", json!({"counted": 30_000, "note": ""})).unwrap();
    call(&mut s, "open_shift", json!({"cashier": "", "cash": 50_000})).unwrap();
    call(&mut s, "void_sale", json!({"id": a["id"], "reason": "Retur"})).unwrap();
    assert_eq!(call(&mut s, "shift_now", Value::Null).unwrap()["expected_cash"], 30_000);
}

#[test]
fn points_are_earned_spent_and_returned() {
    let mut s = store();
    call(&mut s, "save_config", json!({"config": {"store_name": "T", "setup_done": true, "points_per": 10_000, "point_value": 500, "queue_numbers": true}})).unwrap();
    let id = product(&mut s, "Kopi", 10_000, None);
    let points = |s: &mut Store| call(s, "customers", Value::Null).unwrap()[0]["points"].as_i64().unwrap();
    let a = pay(&mut s, "r1", json!({"lines": [line(id, 5, &[])], "customer": "Budi"}), "qris", 50_000, 0).unwrap();
    assert_eq!((&a["points_earned"], &a["queue"]), (&json!(5), &json!(1)));
    let cart = |p: i64| json!({"lines": [line(id, 1, &[])], "customer": "budi ", "points": p});
    assert_eq!(pay(&mut s, "r2", cart(6), "qris", 7_000, 0).unwrap_err().to_string(), "Poin budi tinggal 5");
    let b = pay(&mut s, "r2", cart(5), "qris", 7_500, 0).unwrap();
    assert_eq!((&b["points_used"], &b["points_value"], &b["points_earned"]), (&json!(5), &json!(2_500), &json!(0)));
    assert_eq!(points(&mut s), 0);
    call(&mut s, "void_sale", json!({"id": b["id"], "reason": "x"})).unwrap();
    assert_eq!(points(&mut s), 5);
    // Tanpa nama tidak ada poin yang bisa ditukar.
    assert!(pay(&mut s, "r3", json!({"lines": [line(id, 1, &[])], "points": 1}), "qris", 9_500, 0).is_err());
}

#[test]
fn customers_can_be_renamed_and_merged() {
    let mut s = store();
    enable_debt(&mut s);
    let id = product(&mut s, "Kopi", 10_000, None);
    for (i, name) in ["Budi", "budi", "Bdi"].iter().enumerate() {
        pay(&mut s, &format!("r{i}"), json!({"lines": [line(id, 1, &[])], "customer": name}), "debt", 10_000, 0).unwrap();
    }
    call(&mut s, "pay_debt", json!({"customer": "Bdi", "amount": 4_000, "method": "cash"})).unwrap();
    call(&mut s, "save_customer", json!({"old": "Bdi", "name": "Budi", "phone": "0812", "note": ""})).unwrap();
    let c = call(&mut s, "customers", Value::Null).unwrap();
    assert_eq!(c.as_array().unwrap().len(), 1);
    assert_eq!((&c[0]["visits"], &c[0]["balance"], &c[0]["phone"]), (&json!(3), &json!(26_000), &json!("0812")));
    assert_eq!(call(&mut s, "customer_sales", json!({"name": "BUDI"})).unwrap().as_array().unwrap().len(), 3);
    call(&mut s, "delete_customer", json!({"name": "Budi"})).unwrap();
    assert_eq!(call(&mut s, "customers", Value::Null).unwrap()[0]["visits"], 3);
    // Kasir boleh mencatat kontak, tetapi tidak mengganti nama di transaksi.
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    call(&mut s, "lock", Value::Null).unwrap();
    call(&mut s, "save_customer", json!({"old": null, "name": "Ani", "phone": "", "note": ""})).unwrap();
    assert!(matches!(call(&mut s, "save_customer", json!({"old": "Budi", "name": "Tono", "phone": "", "note": ""})), Err(Error::Locked)));
    for (cmd, args) in [("stock_in", json!({"items": [], "note": ""})), ("stock_count", json!({"items": []})),
        ("bulk_price", json!({"category_id": null, "bp": 0, "amount": 0, "round": 1, "dry": true})), ("delete_customer", json!({"name": "Ani"}))] {
        assert!(matches!(call(&mut s, cmd, args), Err(Error::Locked)), "{cmd}");
    }
}

#[test]
fn stock_in_averages_cost_and_count_fixes_stock() {
    let mut s = store();
    let a = product(&mut s, "Kopi", 10_000, Some(10)); // modal 5.000
    let b = product(&mut s, "Teh", 4_000, None);
    call(&mut s, "stock_in", json!({"items": [{"id": a, "qty": 10, "cost": 7_000}], "note": "Toko Maju"})).unwrap();
    let c = s.catalog().unwrap();
    let k = c.products.iter().find(|p| p.id == a).unwrap();
    assert_eq!((k.stock, k.cost), (Some(20), Some(6_000)));
    // Satu barang yang salah membatalkan semuanya.
    assert!(call(&mut s, "stock_in", json!({"items": [{"id": a, "qty": 1, "cost": null}, {"id": b, "qty": 1, "cost": null}], "note": ""})).is_err());
    assert_eq!(stock(&mut s, a), 20);
    assert_eq!(call(&mut s, "stock_count", json!({"items": [{"id": a, "counted": 18}]})).unwrap(), 1);
    assert_eq!(call(&mut s, "stock_count", json!({"items": [{"id": a, "counted": 18}]})).unwrap(), 0);
    let h = call(&mut s, "stock_history", json!({"id": a})).unwrap();
    assert_eq!((&h[0]["delta"], &h[0]["reason"], &h[1]["reason"]), (&json!(-2), &json!("Stok opname"), &json!("Toko Maju")));
}

#[test]
fn bulk_price_previews_then_saves() {
    let mut s = store();
    product(&mut s, "Kopi", 10_300, None);
    product(&mut s, "Gratis", 0, None);
    let args = |dry: bool, bp: i64| json!({"category_id": null, "bp": bp, "amount": 0, "round": 500, "dry": dry});
    let p = call(&mut s, "bulk_price", args(true, 1_000)).unwrap();
    assert_eq!(p, json!([{"name": "Kopi", "old": 10_300, "new": 11_500}]));
    assert_eq!(s.catalog().unwrap().products.iter().map(|p| p.price).max(), Some(10_300));
    call(&mut s, "bulk_price", args(false, 1_000)).unwrap();
    assert_eq!(s.catalog().unwrap().products.iter().map(|p| p.price).max(), Some(11_500));
    assert!(call(&mut s, "bulk_price", json!({"category_id": null, "bp": 0, "amount": -20_000, "round": 1, "dry": false})).is_err());
}

#[test]
fn report_breaks_down_products() {
    let mut s = store();
    let cat = call(&mut s, "save_category", json!({"id": null, "name": "Minuman"})).unwrap();
    let id = call(&mut s, "save_product", json!({"product": {"name": "Kopi", "price": 10_000, "cost": 6_000, "category_id": cat}})).unwrap().as_i64().unwrap();
    product(&mut s, "Roti", 5_000, None);
    buy(&mut s, "r", id, 3, 30_000, "cash").unwrap();
    let d = today(&s);
    let r = call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    assert_eq!(r["products"], json!([{"name": "Kopi", "qty": 3, "total": 30_000, "profit": 12_000}]));
    assert_eq!(r["categories"], json!([{"name": "Minuman", "qty": 3, "total": 30_000}]));
    assert_eq!(r["unsold"], json!(["Roti"]));
}

#[test]
fn automatic_backups_rotate_and_restore() {
    let dir = std::env::temp_dir().join(format!("kasir-otomatis-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let mut s = store();
    assert!(!s.auto_backup(&dir).unwrap(), "data kosong tidak dicadangkan");
    product(&mut s, "Kopi", 10_000, None);
    for i in 1..=8 {
        std::fs::write(dir.join(format!("otomatis-2020-01-0{i}.kasir")), b"lama").unwrap();
    }
    assert!(s.auto_backup(&dir).unwrap());
    assert!(!s.auto_backup(&dir).unwrap());
    let list = Store::list_backups(&dir);
    assert_eq!(list.len(), 7);
    assert!(!list.iter().any(|b| b.name.ends_with("01-01.kasir") || b.name.ends_with("01-02.kasir")));
    let name = format!("otomatis-{}.kasir", today(&s));
    product(&mut s, "Teh", 5_000, None);
    assert!(s.restore_auto(&dir, "../rahasia.kasir").is_err());
    assert!(s.restore_auto(&dir, "otomatis-2020-01-05.kasir").is_err());
    assert_eq!(s.catalog().unwrap().products.len(), 2);
    s.restore_auto(&dir, &name).unwrap();
    assert_eq!(s.catalog().unwrap().products.len(), 1);
    s.restore_auto(&dir, "sebelum-pulih.kasir").unwrap();
    assert_eq!(s.catalog().unwrap().products.len(), 2);
    Store::clear_backups(&dir).unwrap();
    assert!(Store::list_backups(&dir).is_empty());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn data_from_1_3_is_copied_then_upgraded() {
    let dir = std::env::temp_dir().join(format!("kasir-naik-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("kasir.db");
    {
        let db = rusqlite::Connection::open(&path).unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        db.execute_batch("PRAGMA user_version=1; INSERT INTO products(name,price) VALUES ('Kopi',5000);").unwrap();
    }
    let s = Store::open(&path).unwrap();
    assert_eq!(s.catalog().unwrap().products[0].now_price, 5_000);
    let old = rusqlite::Connection::open(dir.join(BACKUP_DIR).join("sebelum-pembaruan-1.kasir")).unwrap();
    assert_eq!(old.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    drop((s, old));
    std::fs::remove_dir_all(&dir).unwrap();
}

// ---- 2.1.0

fn configure(s: &mut Store, patch: Value) {
    let mut c = serde_json::to_value(s.config()).unwrap();
    for (k, v) in patch.as_object().unwrap() {
        c[k] = v.clone();
    }
    call(s, "save_config", json!({ "config": c })).unwrap();
}

#[test]
fn saved_discount_follows_settings_and_minimum() {
    let mut s = store();
    configure(&mut s, json!({"discounts": [
        {"name": "Member", "kind": "percent", "value": 1_000, "min": 50_000},
        {"name": " ", "kind": "amount", "value": 5}, {"name": "member", "kind": "amount", "value": 9_000}
    ], "receipt_savings": true}));
    assert_eq!(s.config().discounts.len(), 1);
    let id = product(&mut s, "Kopi", 10_000, None);
    let cart = |qty: i64, name: &str| json!({"lines": [line(id, qty, &[])], "discount_name": name, "discount_kind": "amount", "discount_value": 49_000});
    let total = |s: &mut Store, c: Value| call(s, "quote", json!({ "cart": c })).unwrap()["total"].clone();
    // Angka dari layar diabaikan jika diskonnya bernama.
    assert_eq!(total(&mut s, cart(5, "Member")), 45_000);
    assert_eq!(total(&mut s, cart(4, "Member")), 40_000);
    assert_eq!(total(&mut s, cart(5, "Sudah dihapus")), 50_000);
    let a = pay(&mut s, "r1", cart(5, "Member"), "qris", 45_000, 0).unwrap();
    let text = call(&mut s, "receipt", json!({"id": a["id"]})).unwrap();
    assert!(text.as_str().unwrap().contains("Diskon Member") && text.as_str().unwrap().contains("Kamu hemat"), "{text}");
    let b = pay(&mut s, "r2", cart(4, "Member"), "qris", 40_000, 0).unwrap();
    assert_eq!(b["discount_name"], "");
}

#[test]
fn cashier_discount_above_limit_needs_the_owner() {
    let mut s = store();
    configure(&mut s, json!({"staff_discount_bp": 1_000, "discounts": [{"name": "Karyawan", "kind": "percent", "value": 5_000}]}));
    let id = product(&mut s, "Kopi", 10_000, Some(20));
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    call(&mut s, "lock", Value::Null).unwrap();
    let cart = |line_off: i64, off: i64, name: &str| json!({"discount_kind": "amount", "discount_value": off, "discount_name": name,
        "lines": [{"product_id": id, "name": "", "price": 0, "qty": 2, "discount": line_off}]});
    pay(&mut s, "r1", cart(1_000, 1_000, ""), "qris", 18_000, 0).unwrap();
    assert!(matches!(pay(&mut s, "r2", cart(1_000, 1_001, ""), "qris", 17_999, 0), Err(Error::Locked)));
    assert!(matches!(pay(&mut s, "r2", cart(2_001, 0, "Karyawan"), "qris", 8_999, 0), Err(Error::Locked)));
    assert_eq!(stock(&mut s, id), 18);
    pay(&mut s, "r3", cart(0, 0, "Karyawan"), "qris", 10_000, 0).unwrap();
    call(&mut s, "unlock", json!({"pin": "1234"})).unwrap();
    pay(&mut s, "r2", cart(1_000, 1_001, ""), "qris", 17_999, 0).unwrap();
}

#[test]
fn owner_chooses_what_cashiers_may_do() {
    let mut s = store();
    let id = product(&mut s, "Kopi", 10_000, None);
    let a = buy(&mut s, "r1", id, 1, 10_000, "cash").unwrap();
    let b = buy(&mut s, "r2", id, 1, 10_000, "cash").unwrap();
    call(&mut s, "set_pin", json!({"pin": "1234"})).unwrap();
    call(&mut s, "lock", Value::Null).unwrap();
    assert!(matches!(call(&mut s, "void_sale", json!({"id": a["id"], "reason": "x"})), Err(Error::Locked)));
    call(&mut s, "unlock", json!({"pin": "1234"})).unwrap();
    configure(&mut s, json!({"staff_void": true, "lock_minutes": 30}));
    s.age_owner(20 * 60_000);
    assert!(s.is_owner().unwrap());
    s.age_owner(11 * 60_000);
    assert!(!s.is_owner().unwrap());
    call(&mut s, "void_sale", json!({"id": b["id"], "reason": "x"})).unwrap();
    assert!(matches!(call(&mut s, "shifts", json!({"day": null})), Err(Error::Locked)));
}

#[test]
fn order_types_reach_receipt_kitchen_and_report() {
    let mut s = store();
    configure(&mut s, json!({"order_types": ["Makan di tempat", "Bawa pulang", "Bawa pulang ", ""], "queue_numbers": true,
        "cashiers": ["Sari"], "require_cashier": true, "require_customer": true}));
    assert_eq!(s.config().order_types.len(), 2);
    let id = product(&mut s, "Nasi goreng spesial dengan telur mata sapi dan kerupuk", 20_000, None);
    let go = |s: &mut Store, req: &str, kind: &str, customer: &str, cashier: &str| call(s, "checkout", json!({
        "request_id": req, "method": "qris", "paid": 0, "cashier": cashier, "expected_total": 40_000,
        "cart": {"order_type": kind, "customer": customer, "note": "Meja dekat jendela", "lines": [{"product_id": id, "name": "", "price": 0, "qty": 2, "note": "Tidak pedas"}]}}));
    assert_eq!(go(&mut s, "a", "", " ", "Sari").unwrap_err().to_string(), "Isi nama pelanggan dulu");
    assert_eq!(go(&mut s, "a", "", "Budi", "").unwrap_err().to_string(), "Pilih nama kasir dulu");
    let a = go(&mut s, "a", "Bawa pulang", "Budi", "Sari").unwrap();
    assert_eq!(go(&mut s, "b", "Sudah dihapus", "budi", "Sari").unwrap()["order_type"], "Makan di tempat");
    let sale = s.sale(a["id"].as_i64().unwrap()).unwrap();
    for paper in [58, 80] {
        let mut cfg = s.config().clone();
        cfg.printer.paper = paper;
        let k = receipt::kitchen(&sale, &cfg);
        assert!(k.iter().all(|l| l.chars().count() <= cfg.columns()), "{k:#?}");
        let text = k.join("\n");
        assert!(["ANTREAN 1", "Bawa pulang", "2 x Nasi goreng", "(Tidak pedas)", "Meja dekat jendela"].iter().all(|t| text.contains(t)), "{text}");
        assert!(!text.contains("20.000") && !text.contains("40.000"), "{text}");
        // Laci dibuka sekali, tanpa kertas jika struknya tidak diminta.
        assert_eq!(receipt::job(&sale, &cfg, 0, false, true), [0x1b, b'@', 0x1b, b'p', 0, 25, 250]);
        let one = receipt::job(&sale, &cfg, 1, false, false);
        assert_eq!(receipt::job(&sale, &cfg, 2, false, false).len(), one.len() * 2);
        assert!(receipt::job(&sale, &cfg, 1, true, false).starts_with(&one));
    }
    let mut cfg = s.config().clone();
    assert!(receipt::text(&sale, &cfg).contains("Sari"));
    cfg.receipt_cashier = false;
    assert!(!receipt::text(&sale, &cfg).contains("Sari"));
    let d = today(&s);
    let r = call(&mut s, "report", json!({"from": d, "to": d})).unwrap();
    assert_eq!(r["order_types"].as_array().unwrap().len(), 2);
    assert_eq!((&r["customers"][0]["qty"], &r["customers"][0]["total"]), (&json!(2), &json!(80_000)));
    assert!(s.export_sales(&d, &d).unwrap().contains("Bawa pulang"));
}

#[test]
fn hidden_and_expiry_survive_import() {
    let mut s = store();
    let save = |s: &mut Store, extra: Value| {
        let mut p = json!({"name": "Susu", "price": 5_000});
        for (k, v) in extra.as_object().unwrap() {
            p[k] = v.clone();
        }
        call(s, "save_product", json!({ "product": p }))
    };
    let id = save(&mut s, json!({"hidden": true, "expires": "2027-01-31"})).unwrap();
    assert!(save(&mut s, json!({"id": id, "expires": "31-01-2027"})).is_err());
    call(&mut s, "import_products", json!({"text": "nama,harga\nSusu,6000"})).unwrap();
    let p = s.catalog().unwrap().products.remove(0);
    assert_eq!((p.price, p.hidden, p.expires.as_deref()), (6_000, true, Some("2027-01-31")));
    save(&mut s, json!({"id": id, "hidden": false, "expires": ""})).unwrap();
    let p = s.catalog().unwrap().products.remove(0);
    assert_eq!((p.hidden, p.expires), (false, None));
}
