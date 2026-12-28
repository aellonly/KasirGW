//! Fitur perangkat: printer, berbagi, dan bilah sistem.
//! Bagian Android ada di `gen/android/app/src/main/java/id/web/kasirgw/DevicePlugin.kt`.

use kasir_core::{error::Result, Error};
use serde_json::{json, Value};
use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;
use tauri::{plugin::TauriPlugin, Manager, Wry};

pub struct Device(#[cfg(target_os = "android")] tauri::plugin::PluginHandle<Wry>);

pub fn init() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("device")
        .setup(|app, _api| {
            #[cfg(target_os = "android")]
            app.manage(Device(_api.register_android_plugin("id.web.kasirgw", "DevicePlugin")?));
            #[cfg(not(target_os = "android"))]
            app.manage(Device());
            Ok(())
        })
        .build()
}

impl Device {
    #[cfg(target_os = "android")]
    fn call(&self, cmd: &str, args: Value) -> Result<Value> {
        use tauri::plugin::mobile::PluginInvokeError;
        self.0.run_mobile_plugin(cmd, args).map_err(|e| {
            Error::User(match e {
                PluginInvokeError::InvokeRejected(r) => r.message.unwrap_or_else(|| "Perangkat menolak permintaan".into()),
                e => e.to_string(),
            })
        })
    }

    #[cfg(not(target_os = "android"))]
    fn call(&self, _cmd: &str, _args: Value) -> Result<Value> {
        Err(Error::User("Fitur ini hanya tersedia di Android".into()))
    }

    #[cfg(windows)]
    pub fn printers(&self) -> Result<Value> {
        crate::winprint::list().map(|names| {
            names.into_iter().map(|n| json!({ "name": n, "address": n })).collect()
        })
    }

    #[cfg(not(windows))]
    pub fn printers(&self) -> Result<Value> {
        Ok(self.call("listPrinters", json!({}))?["devices"].take())
    }

    pub fn print_bluetooth(&self, address: &str, bytes: &[u8]) -> Result<()> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        self.call("print", json!({ "address": address, "data": STANDARD.encode(bytes) })).map(drop)
    }

    pub fn share(&self, text: &str) -> Result<()> {
        self.call("share", json!({ "text": text })).map(drop)
    }

    /// `png` dalam base64.
    pub fn share_image(&self, png: &str) -> Result<()> {
        self.call("shareImage", json!({ "data": png })).map(drop)
    }

    #[cfg_attr(desktop, allow(dead_code))]
    pub fn set_bars(&self, dark: bool, color: &str) -> Result<()> {
        self.call("setBars", json!({ "dark": dark, "color": color })).map(drop)
    }

    pub fn keep_awake(&self, on: bool) -> Result<()> {
        self.call("keepAwake", json!({ "on": on })).map(drop)
    }

    pub fn to_background(&self) -> Result<()> {
        self.call("toBackground", json!({})).map(drop)
    }
}

pub fn print_network(address: &str, bytes: &[u8]) -> Result<()> {
    let full = if address.contains(':') { address.to_string() } else { format!("{address}:9100") };
    let offline = || Error::User(format!("Printer {full} tidak menjawab. Periksa listrik dan Wi-Fi-nya"));
    let addr = full.to_socket_addrs().ok().and_then(|mut a| a.next()).ok_or_else(offline)?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(4)).map_err(|_| offline())?;
    s.set_write_timeout(Some(Duration::from_secs(8)))?;
    s.write_all(bytes).and_then(|_| s.flush()).map_err(|_| offline())
}
