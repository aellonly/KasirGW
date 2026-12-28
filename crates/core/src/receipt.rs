//! Tata letak struk. Pratinjau, teks yang dibagikan, dan cetakan memakai baris yang sama.

use crate::config::Config;
use crate::options::choice_text;
use crate::sales::Sale;

pub fn rupiah(v: i64) -> String {
    let digits = v.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push('.');
        }
        out.push(c);
    }
    if v < 0 { format!("-{out}") } else { out }
}

fn wrap(s: &str, w: usize) -> Vec<String> {
    let mut out = vec![];
    for para in s.lines() {
        let mut line = String::new();
        for word in para.split_whitespace() {
            let mut word: Vec<char> = word.chars().collect();
            while !word.is_empty() {
                let used = line.chars().count();
                let gap = usize::from(used > 0);
                if used + gap + word.len() <= w {
                    if gap == 1 {
                        line.push(' ');
                    }
                    line.extend(word.drain(..));
                } else if used > 0 {
                    out.push(std::mem::take(&mut line));
                } else {
                    // Kata lebih panjang dari kertas.
                    out.push(word.drain(..w).collect());
                }
            }
        }
        if !line.is_empty() {
            out.push(line);
        }
    }
    out
}

fn center(s: &str, w: usize) -> Vec<String> {
    wrap(s, w)
        .into_iter()
        .map(|l| format!("{}{l}", " ".repeat((w - l.chars().count()) / 2)))
        .collect()
}

fn pair(left: &str, right: &str, w: usize) -> Vec<String> {
    let (l, r) = (left.chars().count(), right.chars().count());
    if l + r < w {
        return vec![format!("{left}{}{right}", " ".repeat(w - l - r))];
    }
    let mut out = wrap(left, w);
    out.push(format!("{}{right}", " ".repeat(w.saturating_sub(r))));
    out
}

pub fn lines(s: &Sale, cfg: &Config) -> Vec<String> {
    let w = cfg.columns();
    let rule = "-".repeat(w);
    let mut o = center(&cfg.store_name, w);
    for t in [&cfg.store_address, &cfg.store_phone, &cfg.receipt_header] {
        o.extend(center(t, w));
    }
    o.push(rule.clone());
    o.extend(pair(&s.no, &s.time, w));
    if s.queue > 0 {
        o.extend(pair("Antrean", &s.queue.to_string(), w));
    }
    if !s.order_type.is_empty() {
        o.extend(pair("Pesanan", &s.order_type, w));
    }
    if cfg.receipt_cashier && !s.cashier.is_empty() {
        o.extend(pair("Kasir", &s.cashier, w));
    }
    if !s.customer.is_empty() {
        o.extend(pair("Pelanggan", &s.customer, w));
    }
    if s.void_at.is_some() {
        o.extend(center("*** DIBATALKAN ***", w));
    }
    o.push(rule.clone());
    for l in &s.lines {
        o.extend(wrap(&l.name, w));
        if !l.choices.is_empty() {
            o.extend(wrap(&choice_text(&l.choices), w - 2).into_iter().map(|x| format!("  {x}")));
        }
        o.extend(pair(&format!("  {} x {}", l.qty, rupiah(l.price)), &rupiah(l.price * l.qty), w));
        if l.discount > 0 {
            o.extend(pair("  Potongan", &rupiah(-l.discount), w));
        }
        if !l.note.is_empty() {
            o.extend(wrap(&format!("({})", l.note), w - 2).into_iter().map(|x| format!("  {x}")));
        }
    }
    o.push(rule.clone());
    if s.subtotal != s.total {
        o.extend(pair("Subtotal", &rupiah(s.subtotal), w));
    }
    if s.discount > s.points_value {
        o.extend(pair(format!("Diskon {}", s.discount_name).trim(), &rupiah(s.points_value - s.discount), w));
    }
    if s.points_value > 0 {
        o.extend(pair(&format!("Tukar {} poin", rupiah(s.points_used)), &rupiah(-s.points_value), w));
    }
    if s.service > 0 {
        o.extend(pair("Layanan", &rupiah(s.service), w));
    }
    if s.tax > 0 && !s.tax_inclusive {
        o.extend(pair(&s.tax_name, &rupiah(s.tax), w));
    }
    if s.rounding != 0 {
        o.extend(pair("Pembulatan", &rupiah(s.rounding), w));
    }
    o.extend(pair("TOTAL", &format!("Rp {}", rupiah(s.total)), w));
    if s.split_cash > 0 {
        let rest = if s.method_kind == "debt" { format!("{} (belum dibayar)", s.main_method) } else { s.main_method.clone() };
        o.extend(pair(cfg.cash_name(), &rupiah(s.split_cash), w));
        o.extend(pair(&rest, &rupiah(s.total - s.split_cash), w));
    } else if s.method_kind == "debt" {
        o.extend(pair(&s.method, "Belum dibayar", w));
    } else {
        o.extend(pair(&s.method, &rupiah(s.paid), w));
    }
    if s.change > 0 {
        o.extend(pair("Kembali", &rupiah(s.change), w));
    }
    if s.tax > 0 && s.tax_inclusive {
        o.extend(pair(&format!("Termasuk {}", s.tax_name), &rupiah(s.tax), w));
    }
    let saved = s.discount + s.lines.iter().map(|l| l.discount).sum::<i64>();
    if cfg.receipt_savings && saved > 0 {
        o.extend(pair("Kamu hemat", &rupiah(saved), w));
    }
    if s.points_earned > 0 {
        o.extend(pair("Poin didapat", &rupiah(s.points_earned), w));
    }
    if !s.note.is_empty() {
        o.push(rule.clone());
        o.extend(wrap(&s.note, w));
    }
    if !cfg.receipt_footer.trim().is_empty() {
        o.push(rule);
        o.extend(center(&cfg.receipt_footer, w));
    }
    o
}

pub fn text(s: &Sale, cfg: &Config) -> String {
    lines(s, cfg).join("\n")
}

/// Daftar pesanan tanpa harga untuk dapur.
pub fn kitchen(s: &Sale, cfg: &Config) -> Vec<String> {
    let w = cfg.columns();
    let rule = "-".repeat(w);
    let mut o = center(&if s.queue > 0 { format!("ANTREAN {}", s.queue) } else { "PESANAN".into() }, w);
    if !s.order_type.is_empty() {
        o.extend(center(&s.order_type, w));
    }
    o.push(rule.clone());
    o.extend(pair(&s.no, &s.time, w));
    if !s.customer.is_empty() {
        o.extend(pair("Pelanggan", &s.customer, w));
    }
    if s.void_at.is_some() {
        o.extend(center("*** DIBATALKAN ***", w));
    }
    o.push(rule.clone());
    let indent = |t: &str| wrap(t, w - 3).into_iter().map(|x| format!("   {x}")).collect::<Vec<_>>();
    for l in &s.lines {
        o.extend(wrap(&format!("{} x {}", l.qty, l.name), w));
        o.extend(indent(&choice_text(&l.choices)));
        if !l.note.is_empty() {
            o.extend(indent(&format!("({})", l.note)));
        }
    }
    if !s.note.is_empty() {
        o.push(rule);
        o.extend(wrap(&s.note, w));
    }
    o
}

/// Semua yang dikirim ke printer dalam sekali sambung. `copies` nol berarti tanpa struk.
pub fn job(s: &Sale, cfg: &Config, copies: i64, with_kitchen: bool, open_drawer: bool) -> Vec<u8> {
    let mut b = if open_drawer { vec![0x1b, b'@', 0x1b, b'p', 0, 25, 250] } else { vec![] };
    let receipt = lines(s, cfg);
    for _ in 0..copies.clamp(0, 3) {
        b.extend(escpos(&receipt, cfg, false));
    }
    if with_kitchen {
        b.extend(escpos(&kitchen(s, cfg), cfg, true));
    }
    b
}

/// Perintah ESC/POS untuk printer thermal. `tall`: semua huruf dua kali lebih tinggi.
pub fn escpos(lines: &[String], cfg: &Config, tall: bool) -> Vec<u8> {
    let mut b = vec![0x1b, b'@'];
    for l in lines {
        let bold = l.starts_with("TOTAL") && !tall;
        let high = tall || (bold && cfg.printer.large_total);
        if high {
            b.extend([0x1d, b'!', 1]);
        }
        if bold {
            b.extend([0x1b, b'E', 1]);
        }
        // Printer murah hanya paham ASCII.
        b.extend(l.chars().map(|c| match c {
            ' '..='~' => c as u8,
            '’' | '‘' => b'\'',
            '“' | '”' => b'"',
            '–' | '—' => b'-',
            'é' | 'è' | 'ê' => b'e',
            _ => b'?',
        }));
        b.push(b'\n');
        if bold {
            b.extend([0x1b, b'E', 0]);
        }
        if high {
            b.extend([0x1d, b'!', 0]);
        }
    }
    b.extend([0x1b, b'd', 4]);
    if cfg.printer.cut {
        b.extend([0x1d, b'V', 66, 0]);
    }
    b
}

pub fn test_page(cfg: &Config) -> Vec<String> {
    let w = cfg.columns();
    let mut o = center(&cfg.store_name, w);
    o.push("-".repeat(w));
    o.extend(center("Printer siap dipakai", w));
    o.extend(pair("Kiri", "Kanan", w));
    o.push("-".repeat(w));
    o
}
