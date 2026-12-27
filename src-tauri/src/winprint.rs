//! Printer yang terpasang di Windows (USB, jaringan, atau Bluetooth lewat driver).
//! Struk dikirim mentah sebagai ESC/POS, jadi hasilnya sama dengan di Android.

use kasir_core::{error::Result, Error};
use std::ptr::{null, null_mut};
use windows_sys::Win32::Graphics::Printing::*;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

pub fn list() -> Result<Vec<String>> {
    let failed = || Error::User("Daftar printer Windows tidak bisa dibaca".into());
    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    let (mut size, mut count) = (0u32, 0u32);
    unsafe {
        EnumPrintersW(flags, null(), 4, null_mut(), 0, &mut size, &mut count);
        if size == 0 {
            return Ok(vec![]);
        }
        // u64 menjaga perataan memori yang dibutuhkan PRINTER_INFO_4W.
        let mut buf = vec![0u64; (size as usize).div_ceil(8)];
        if EnumPrintersW(flags, null(), 4, buf.as_mut_ptr().cast(), size, &mut size, &mut count) == 0 {
            return Err(failed());
        }
        let rows = std::slice::from_raw_parts(buf.as_ptr().cast::<PRINTER_INFO_4W>(), count as usize);
        Ok(rows
            .iter()
            .filter(|r| !r.pPrinterName.is_null())
            .map(|r| {
                let len = (0..).take_while(|&i| *r.pPrinterName.add(i) != 0).count();
                String::from_utf16_lossy(std::slice::from_raw_parts(r.pPrinterName, len))
            })
            .collect())
    }
}

pub fn print(name: &str, bytes: &[u8]) -> Result<()> {
    let failed = || Error::User(format!("Printer {name} tidak bisa dipakai. Pastikan menyala dan terpasang di Windows"));
    let (wname, mut title, mut raw) = (wide(name), wide("Struk KasirGW"), wide("RAW"));
    let doc = DOC_INFO_1W { pDocName: title.as_mut_ptr(), pOutputFile: null_mut(), pDatatype: raw.as_mut_ptr() };
    unsafe {
        let mut printer = std::mem::zeroed();
        if OpenPrinterW(wname.as_ptr(), &mut printer, null()) == 0 {
            return Err(failed());
        }
        let mut ok = false;
        if StartDocPrinterW(printer, 1, &doc) != 0 {
            if StartPagePrinter(printer) != 0 {
                let mut done = 0u32;
                ok = WritePrinter(printer, bytes.as_ptr().cast(), bytes.len() as u32, &mut done) != 0
                    && done as usize == bytes.len();
                EndPagePrinter(printer);
            }
            EndDocPrinter(printer);
        }
        ClosePrinter(printer);
        if ok { Ok(()) } else { Err(failed()) }
    }
}
