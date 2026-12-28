//! Save files in Downloads. The name comes from the WebView (a chat file can have any name), so it is only a name:
//! no path, no hidden file, and no file that is already there.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::Path;

use base64::Engine;

/// More than the largest chat file (5 MiB) and any export.
const MAX_BYTES: usize = 64 * 1024 * 1024;
/// File systems take 255 bytes. The rest is for ` (99)`.
const MAX_NAME: usize = 200;
const MAX_COPIES: u32 = 99;

pub fn decode(data: &str) -> Result<Vec<u8>, String> {
    if data.len() / 4 * 3 > MAX_BYTES {
        return Err("the file is too large".into());
    }
    base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "the file is not correct".into())
}

fn cut(text: &str, max: usize) -> &str {
    let mut end = text.len().min(max);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// The name in two parts: `photo` and `.png`.
fn safe_name(name: &str) -> (String, String) {
    let clean: String =
        name.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c }).collect();
    // Windows removes a dot or a space at the end. A dot at the start hides the file.
    let clean = clean.trim_start_matches(['.', ' ']).trim_end_matches(['.', ' ']);
    let (stem, extension) = match clean.rfind('.') {
        Some(at) if clean.len() - at <= 16 => clean.split_at(at),
        _ => (clean, ""),
    };
    let stem = cut(stem, MAX_NAME - extension.len()).trim_end();
    let device = stem.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    let reserved = matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (device.len() == 4
            && (device.starts_with("COM") || device.starts_with("LPT"))
            && device.ends_with(|c: char| c.is_ascii_digit()));
    let stem = match stem {
        "" => "file".to_string(),
        _ if reserved => format!("_{stem}"),
        _ => stem.to_string(),
    };
    (stem, extension.to_string())
}

/// A file with the same name stays, and the new one gets a number.
pub fn save(dir: &Path, name: &str, bytes: &[u8]) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let (stem, extension) = safe_name(name);
    for copy in 1..=MAX_COPIES {
        let file_name = if copy == 1 { format!("{stem}{extension}") } else { format!("{stem} ({copy}){extension}") };
        let path = dir.join(file_name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                return file.write_all(bytes).inspect_err(|_| {
                    let _ = fs::remove_file(&path);
                });
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(ErrorKind::AlreadyExists.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn joined(name: &str) -> String {
        let (stem, extension) = safe_name(name);
        stem + &extension
    }

    #[test]
    fn a_name_never_leaves_the_folder() {
        assert_eq!(joined("photo.png"), "photo.png");
        assert_eq!(joined("naïve 🦆.webp"), "naïve 🦆.webp");
        assert_eq!(joined("../../.ssh/config"), "_.._.ssh_config");
        assert_eq!(joined("C:\\Windows\\a.txt"), "C__Windows_a.txt");
        assert_eq!(joined(".bashrc"), "bashrc");
        assert_eq!(joined("con.txt"), "_con.txt");
        assert_eq!(joined(".."), "file");
        assert!(joined(&format!("{}.png", "🦆".repeat(100))).len() <= MAX_NAME);
        assert!(joined(&format!("{}.png", "🦆".repeat(100))).ends_with(".png"));
    }

    #[test]
    fn keeps_a_file_that_is_already_there() {
        let dir = tempfile::tempdir().unwrap();
        save(dir.path(), "photo.png", b"one").unwrap();
        save(dir.path(), "photo.png", b"two").unwrap();
        assert_eq!(fs::read(dir.path().join("photo.png")).unwrap(), b"one");
        assert_eq!(fs::read(dir.path().join("photo (2).png")).unwrap(), b"two");
    }

    #[test]
    fn decodes_only_base64() {
        assert_eq!(decode("aGk=").unwrap(), b"hi");
        assert!(decode("not base64!").is_err());
    }
}
