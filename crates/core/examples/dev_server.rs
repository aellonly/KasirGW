//! Menjalankan inti Rust lewat HTTP supaya tampilan bisa dibuka di browser biasa.
//! Hanya untuk pengembangan, dan hanya mendengarkan di komputer sendiri.

use kasir_core::{dispatch, Request, Store};
use tiny_http::{Header, Response, Server};

fn main() {
    std::fs::create_dir_all(".dev-data").unwrap();
    let mut store = Store::open(".dev-data/kasir.db").unwrap();
    let server = Server::http("127.0.0.1:1430").unwrap();
    println!("Inti Kasir berjalan di http://127.0.0.1:1430");
    for mut rq in server.incoming_requests() {
        let url = rq.url().to_string();
        if let Some(rest) = url.strip_prefix("/asset/") {
            let key = rest.split('?').next().unwrap_or("");
            let _ = match store.asset(key).ok().flatten() {
                Some(d) => rq.respond(Response::from_data(d)),
                None => rq.respond(Response::empty(404)),
            };
            continue;
        }
        let mut body = String::new();
        let _ = rq.as_reader().read_to_string(&mut body);
        let out = serde_json::from_str::<serde_json::Value>(&body)
            .map_err(|e| e.to_string())
            .and_then(|v| {
                let tz = v["tz"].as_i64().unwrap_or(420) as i32;
                let req: Request = serde_json::from_value(v["req"].clone()).map_err(|e| e.to_string())?;
                dispatch(&mut store, req, tz).map_err(|e| e.to_string())
            });
        let (code, body) = match out {
            Ok(v) => (200, v.to_string()),
            Err(e) => (400, serde_json::Value::String(e).to_string()),
        };
        let json = Header::from_bytes("Content-Type", "application/json").unwrap();
        let _ = rq.respond(Response::from_string(body).with_status_code(code).with_header(json));
    }
}
