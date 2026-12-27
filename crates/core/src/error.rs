use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// Pesan yang aman dan berguna untuk ditampilkan ke kasir.
    #[error("{0}")]
    User(String),
    /// Aksi butuh PIN pemilik. Frontend membuka layar PIN lalu mengulang.
    #[error("TERKUNCI")]
    Locked,
    #[error("Data tidak bisa dibaca atau disimpan: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("Data tidak dikenali: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Berkas CSV tidak bisa dibaca: {0}")]
    Csv(#[from] csv::Error),
    #[error("Berkas tidak bisa dibuka: {0}")]
    Io(#[from] std::io::Error),
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn fail<T>(msg: impl Into<String>) -> Result<T> {
    Err(Error::User(msg.into()))
}
