//! Cadangan otomatis di perangkat, untuk menolong saat data salah ubah atau terhapus.
//! Tidak menggantikan cadangan ke luar perangkat.

use crate::error::{fail, Result};
use crate::store::Store;
use serde::Serialize;
use std::path::{Path, PathBuf};

const KEEP: usize = 7;
const DAILY: &str = "otomatis-";
const BEFORE_RESTORE: &str = "sebelum-pulih.kasir";

#[derive(Debug, Serialize)]
pub struct AutoBackup {
    pub name: String,
    /// Kapan berkasnya dibuat, dalam milidetik.
    pub at: i64,
    pub size: u64,
}

fn files(dir: &Path) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    rd.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "kasir")).collect()
}

fn name_of(p: &Path) -> String {
    p.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// Ditulis ke berkas sementara dulu, supaya cadangan yang setengah jadi tidak pernah terpakai.
fn write(s: &Store, to: &Path) -> Result<()> {
    let tmp = to.with_extension("tmp");
    s.backup_to(&tmp)?;
    std::fs::rename(&tmp, to)?;
    Ok(())
}

impl Store {
    /// Satu cadangan per hari, tujuh hari terakhir disimpan. Hasilnya benar jika baru dibuat.
    pub fn auto_backup(&self, dir: &Path) -> Result<bool> {
        let empty: bool = self.db.query_row("SELECT NOT EXISTS(SELECT 1 FROM products) AND NOT EXISTS(SELECT 1 FROM sales)", [], |r| r.get(0))?;
        let to = dir.join(format!("{DAILY}{}.kasir", self.day_hour(self.now()).0));
        if empty || to.exists() {
            return Ok(false);
        }
        std::fs::create_dir_all(dir)?;
        write(self, &to)?;
        let mut daily: Vec<PathBuf> = files(dir).into_iter().filter(|p| name_of(p).starts_with(DAILY)).collect();
        daily.sort();
        for old in daily.iter().rev().skip(KEEP) {
            let _ = std::fs::remove_file(old);
        }
        Ok(true)
    }

    pub fn list_backups(dir: &Path) -> Vec<AutoBackup> {
        let mut out: Vec<AutoBackup> = files(dir)
            .iter()
            .filter_map(|p| {
                let m = p.metadata().ok()?;
                let at = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
                Some(AutoBackup { name: name_of(p), at, size: m.len() })
            })
            .collect();
        out.sort_by_key(|b| std::cmp::Reverse(b.at));
        out
    }

    /// Memulihkan salah satu cadangan otomatis. Data sekarang disimpan dulu, jadi bisa dikembalikan.
    pub fn restore_auto(&mut self, dir: &Path, name: &str) -> Result<()> {
        // Hanya nama yang benar-benar ada di folder ini, supaya berkas lain tidak bisa dibuka.
        let Some(from) = files(dir).into_iter().find(|p| name_of(p) == name) else {
            return fail("Cadangan ini sudah tidak ada");
        };
        let copy = dir.join("pulihkan.tmp");
        std::fs::copy(from, &copy)?;
        let done = write(self, &dir.join(BEFORE_RESTORE)).and_then(|()| self.restore_from(&copy));
        let _ = std::fs::remove_file(&copy);
        done
    }

    pub fn clear_backups(dir: &Path) -> Result<()> {
        for p in files(dir) {
            std::fs::remove_file(p)?;
        }
        Ok(())
    }
}
