mod device;
#[cfg(windows)]
mod winprint;

use device::Device;
use kasir_core::{config::Config, dispatch, receipt, Error, Request, Store, BACKUP_DIR};
use serde_json::Value;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{http, AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

type Result<T> = kasir_core::error::Result<T>;

/// Dibuka saat pertama dipakai. Jika gagal, pesannya sampai ke layar dan bisa dicoba lagi.
struct Db {
    path: PathBuf,
    store: Mutex<Option<Store>>,
}

impl Db {
    fn backups(&self) -> PathBuf {
        self.path.with_file_name(BACKUP_DIR)
    }

    fn with<T>(&self, f: impl FnOnce(&mut Store) -> Result<T>) -> Result<T> {
        let mut slot = self.store.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_none() {
            if let Some(dir) = self.path.parent() {
                std::fs::create_dir_all(dir)?;
            }
            *slot = Some(Store::open(&self.path)?);
        }
        f(slot.as_mut().expect("baru saja dibuka"))
    }
}

/// Dibaca frontend sebagai "tidak jadi", tanpa pesan kesalahan.
fn cancelled() -> Error {
    Error::User("BATAL".into())
}

// `async` di sini memindahkan kerja database ke thread lain supaya layar tidak tersendat.
#[tauri::command(async)]
fn api(db: State<Db>, req: Request, tz: i32) -> Result<Value> {
    let reset = matches!(req, Request::Reset);
    let out = db.with(|s| dispatch(s, req, tz))?;
    if reset {
        // "Hapus semua data" berarti cadangan otomatisnya juga.
        Store::clear_backups(&db.backups())?;
    }
    Ok(out)
}

fn send_to_printer(device: &Device, cfg: &Config, bytes: &[u8]) -> Result<()> {
    match cfg.printer.kind.as_str() {
        "network" => device::print_network(&cfg.printer.address, bytes),
        #[cfg(windows)]
        "windows" => winprint::print(&cfg.printer.address, bytes),
        "bluetooth" => device.print_bluetooth(&cfg.printer.address, bytes),
        _ => Err(Error::User("Printer belum diatur. Buka Atur, lalu Printer".into())),
    }
}

#[tauri::command(async)]
fn print_sale(db: State<Db>, device: State<Device>, id: i64, copies: i64, kitchen: bool, open_drawer: bool, tz: i32) -> Result<()> {
    let (cfg, bytes) = db.with(|s| {
        s.set_timezone(tz);
        let cfg = s.config().clone();
        let bytes = receipt::job(&s.sale(id)?, &cfg, copies, kitchen, open_drawer && cfg.printer.open_drawer);
        Ok((cfg, bytes))
    })?;
    send_to_printer(&device, &cfg, &bytes)
}

#[tauri::command(async)]
fn print_test(db: State<Db>, device: State<Device>) -> Result<()> {
    let cfg = db.with(|s| Ok(s.config().clone()))?;
    send_to_printer(&device, &cfg, &receipt::escpos(&receipt::test_page(&cfg), &cfg, false))
}

#[tauri::command(async)]
fn list_printers(device: State<Device>) -> Result<Value> {
    device.printers()
}

#[tauri::command(async)]
fn share_text(device: State<Device>, text: String) -> Result<()> {
    device.share(&text)
}

#[tauri::command(async)]
fn share_image(device: State<Device>, png: String) -> Result<()> {
    device.share_image(&png)
}

#[tauri::command(async)]
fn save_image(app: AppHandle, name: String, png: String) -> Result<()> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD.decode(png).map_err(|_| Error::User("Gambar struk rusak. Coba lagi".into()))?;
    save_as(&app, &name, "Gambar PNG", "png", &bytes)
}

/// Bilah sistem Android dan bilah judul Windows mengikuti tema aplikasi.
#[tauri::command(async)]
fn set_bars(window: tauri::WebviewWindow, device: State<Device>, dark: bool, system: bool, color: String) -> Result<()> {
    #[cfg(desktop)]
    {
        use tauri::Theme;
        let _ = (&device, &color);
        let theme = if system { None } else if dark { Some(Theme::Dark) } else { Some(Theme::Light) };
        window.set_theme(theme).map_err(|e| Error::User(e.to_string()))
    }
    #[cfg(mobile)]
    {
        let _ = (window, system);
        device.set_bars(dark, &color)
    }
}

/// Hanya Android. Di Windows, tampilan memakai kunci layar dari WebView.
#[tauri::command(async)]
fn keep_awake(device: State<Device>, on: bool) -> Result<()> {
    device.keep_awake(on)
}

#[tauri::command(async)]
fn to_background(device: State<Device>) -> Result<()> {
    device.to_background()
}

fn save_as(app: &AppHandle, name: &str, kind: &str, ext: &str, bytes: &[u8]) -> Result<()> {
    let path = app
        .dialog()
        .file()
        .set_file_name(name)
        .add_filter(kind, &[ext])
        .blocking_save_file()
        .ok_or_else(cancelled)?;
    let mut o = OpenOptions::new();
    o.write(true).create(true).truncate(true);
    let mut f = app.fs().open(path, o)?;
    f.write_all(bytes)?;
    f.flush()?;
    Ok(())
}

fn temp(app: &AppHandle, name: &str) -> Result<PathBuf> {
    let dir = app.path().app_cache_dir().map_err(|e| Error::User(e.to_string()))?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join(name))
}

#[tauri::command(async)]
fn export_sales(app: AppHandle, db: State<Db>, from: String, to: String, tz: i32) -> Result<()> {
    let csv = db.with(|s| {
        s.require_owner()?;
        s.set_timezone(tz);
        s.export_sales(&from, &to)
    })?;
    // Tanda BOM membuat Excel membaca huruf non-ASCII dengan benar.
    save_as(&app, &format!("penjualan-{from}-{to}.csv"), "CSV", "csv", format!("\u{feff}{csv}").as_bytes())
}

#[tauri::command(async)]
fn export_products(app: AppHandle, db: State<Db>) -> Result<()> {
    let csv = db.with(|s| {
        s.require_owner()?;
        s.export_products()
    })?;
    save_as(&app, "produk.csv", "CSV", "csv", format!("\u{feff}{csv}").as_bytes())
}

#[tauri::command(async)]
fn export_backup(app: AppHandle, db: State<Db>, name: String) -> Result<()> {
    let tmp = temp(&app, "cadangan.tmp")?;
    db.with(|s| {
        s.require_owner()?;
        s.backup_to(&tmp)
    })?;
    let bytes = std::fs::read(&tmp);
    let _ = std::fs::remove_file(&tmp);
    save_as(&app, &name, "Cadangan Kasir", "kasir", &bytes?)
}

#[tauri::command(async)]
fn import_backup(app: AppHandle, db: State<Db>) -> Result<()> {
    db.with(|s| s.require_owner())?;
    // Tanpa filter: Android tidak mengenali akhiran .kasir. Isi berkas diperiksa saat dipulihkan.
    let path: FilePath = app.dialog().file().blocking_pick_file().ok_or_else(cancelled)?;
    let mut o = OpenOptions::new();
    o.read(true);
    let mut bytes = vec![];
    app.fs().open(path, o)?.read_to_end(&mut bytes)?;
    let tmp = temp(&app, "pulihkan.tmp")?;
    std::fs::write(&tmp, bytes)?;
    let done = db.with(|s| s.restore_from(&tmp));
    let _ = std::fs::remove_file(&tmp);
    done
}

/// Dipanggil saat aplikasi dibuka dan selama tetap terbuka. Membuat paling banyak satu per hari.
#[tauri::command(async)]
fn auto_backup(db: State<Db>, tz: i32) -> Result<bool> {
    db.with(|s| {
        s.set_timezone(tz);
        s.auto_backup(&db.backups())
    })
}

#[tauri::command(async)]
fn auto_backups(db: State<Db>) -> Result<Value> {
    db.with(|s| s.require_owner())?;
    Ok(serde_json::to_value(Store::list_backups(&db.backups()))?)
}

#[tauri::command(async)]
fn restore_auto(db: State<Db>, name: String) -> Result<()> {
    db.with(|s| {
        s.require_owner()?;
        s.restore_auto(&db.backups(), &name)
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Dua jendela tidak boleh memakai database yang sama. Yang sudah terbuka dimunculkan.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(device::init());
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    builder
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(Db { path: dir.join("kasir.db"), store: Mutex::new(None) });
            Ok(())
        })
        // Gambar dikirim langsung sebagai berkas, tidak lewat JSON.
        .register_asynchronous_uri_scheme_protocol("foto", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let key = req.uri().path().trim_start_matches('/').to_string();
                let data = app.try_state::<Db>().and_then(|db| db.with(|s| s.asset(&key)).ok().flatten());
                let res = http::Response::builder()
                    .status(if data.is_some() { 200 } else { 404 })
                    .header("Content-Type", "image/webp")
                    // Supaya logo bisa digambar ke struk lalu disimpan.
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Cache-Control", "max-age=31536000, immutable")
                    .body(data.unwrap_or_default());
                if let Ok(res) = res {
                    responder.respond(res);
                }
            });
        })
        .invoke_handler(tauri::generate_handler![
            api, print_sale, print_test, list_printers, share_text, share_image, save_image, set_bars, keep_awake, to_background,
            export_sales, export_products, export_backup, import_backup,
            auto_backup, auto_backups, restore_auto
        ])
        .run(tauri::generate_context!())
        .expect("aplikasi gagal dijalankan");
}
