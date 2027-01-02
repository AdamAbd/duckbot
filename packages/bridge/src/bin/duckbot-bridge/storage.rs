//! Root creates one private directory before clone. No name comes from the Bridge.
use super::{accounts::Accounts, launcher::UNSAFE};
use std::{
    fs::{self, File},
    io,
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::Path,
};

pub const ROOT: &str = "/var/lib/duckbot-runs";
pub const FULL: &str =
    "The Run reached a storage limit. Free disk space and check temporary files.";
pub fn space() -> bool {
    let mut stats = std::mem::MaybeUninit::uninit();
    unsafe {
        if libc::statvfs(c"/var/lib/duckbot-runs".as_ptr(), stats.as_mut_ptr()) != 0 {
            return false;
        }
        let s = stats.assume_init();
        s.f_bavail.saturating_mul(s.f_frsize) >= 512 * 1024 * 1024
            && (s.f_files == 0 || s.f_favail >= 1024)
    }
}

fn parent() -> io::Result<File> {
    match fs::create_dir(ROOT) {
        Ok(()) => (),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
        Err(e) => return Err(e),
    }
    let m = fs::symlink_metadata(ROOT)?;
    if !m.is_dir() || m.uid() != 0 || m.mode() & 0o7777 != 0o700 {
        return Err(io::Error::other(UNSAFE));
    }
    let file = File::open(ROOT)?;
    file.lock()?;
    Ok(file)
}

// The parent lock serializes creation and recovery. The directory lock lasts
// until the launcher reaps its worker, including launches from another Pairing.
pub fn recover() -> io::Result<()> {
    let _parent = parent()?;
    for entry in fs::read_dir(ROOT)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(id) = name.to_str().and_then(|n| n.strip_prefix("run-")) else {
            continue;
        };
        if id.len() != 32
            || !id.bytes().all(|b| b.is_ascii_hexdigit())
            || !entry.file_type()?.is_dir()
        {
            continue;
        }
        let Ok(dir) = File::open(entry.path()) else {
            continue;
        };
        if dir.try_lock().is_ok() {
            remove(&entry.path())?;
        }
    }
    Ok(())
}

// An entry can change type between the directory read and the fd-relative
// open. Retry from the locked root once. Never follow a replacement symlink.
fn remove(path: &Path) -> io::Result<()> {
    fs::remove_dir_all(path).or_else(|_| fs::remove_dir_all(path))
}

pub struct Scratch {
    path: std::path::PathBuf,
    _lock: File,
    creator: u32,
}
impl Scratch {
    pub fn new(ids: Accounts) -> io::Result<Self> {
        let _parent = parent()?;
        let mut random = [0u8; 16];
        getrandom::fill(&mut random).map_err(|_| io::Error::other(UNSAFE))?;
        let path = Path::new(ROOT).join(format!("run-{:032x}", u128::from_ne_bytes(random)));
        fs::create_dir(&path)?;
        let scratch = Self {
            creator: std::process::id(),
            _lock: File::open(&path)?,
            path,
        };
        scratch._lock.lock()?;
        let home = scratch.home();
        fs::create_dir(&home)?;
        fs::set_permissions(&home, fs::Permissions::from_mode(0o700))?;
        std::os::unix::fs::chown(home, Some(ids.run), Some(ids.group))?;
        Ok(scratch)
    }
    pub fn home(&self) -> String {
        format!("{}/home", self.path.display())
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        // Linux std uses fd-relative traversal without following symlinks.
        // ROOT and the random directory stay root-only. Retry failures at startup.
        if std::process::id() == self.creator {
            let _ = remove(&self.path);
        }
    }
}
