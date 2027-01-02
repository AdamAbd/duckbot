//! Desktop-only folder allowlist.
//!
//! - Default: `No access` (empty list). Stored locally (JSON in the app data folder) and
//!   extended only through the Desktop app. The relay can remove an entry.
//! - Every path from the relay is canonicalised (symlinks resolved, `..` removed) and must lie
//!   inside an allowed root. A root is re-canonicalised on every check, so a root that was
//!   replaced by a symlink to somewhere else stops matching.

use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FolderError {
    /// The path does not exist or cannot be resolved.
    NotFound,
    InUse,
    /// The resolved path is outside every allowed folder.
    NotAllowed,
    /// The path is not a directory, is relative, or is too broad (for example `/`).
    Invalid(&'static str),
    Storage(String),
}

impl std::fmt::Display for FolderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FolderError::InUse => write!(f, "folder in use"),
            FolderError::NotFound => write!(f, "folder not found"),
            FolderError::NotAllowed => write!(f, "folder not allowed"),
            FolderError::Invalid(why) => write!(f, "invalid folder: {why}"),
            FolderError::Storage(why) => write!(f, "folder list storage: {why}"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllowedFolder {
    /// Stable id (hex of the first 8 bytes of SHA-256 of the canonical path).
    pub id: String,
    /// Canonical absolute path.
    pub path: String,
    /// Last path component, for display.
    pub name: String,
    /// Unix milliseconds.
    pub added_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    /// Device and inode of a server grant. Never part of the relay payload.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identity: Option<(u64, u64)>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct FileFormat {
    version: u32,
    #[serde(default)]
    updated_at: u64,
    folders: Vec<AllowedFolder>,
}

/// Maximum number of allowed folders (keeps the list readable and the file small).
pub const MAX_FOLDERS: usize = 64;

pub struct FolderAllowlist {
    file: Option<PathBuf>,
    folders: Mutex<Vec<AllowedFolder>>,
    updated_at: std::sync::atomic::AtomicU64,
}

pub fn folder_id(canonical: &Path) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(canonical.to_string_lossy().as_bytes());
    digest[..8].iter().map(|b| format!("{b:02x}")).collect()
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Canonicalise an absolute path. Rejects relative paths and NUL bytes.
pub fn canonicalize(path: &Path) -> Result<PathBuf, FolderError> {
    if !path.is_absolute() {
        return Err(FolderError::Invalid("path must be absolute"));
    }
    if path.as_os_str().as_encoded_bytes().contains(&0) {
        return Err(FolderError::Invalid("path contains NUL"));
    }
    std::fs::canonicalize(path).map_err(|_| FolderError::NotFound)
}

/// Component-wise prefix check on two canonical paths (`/a/bc` is not inside `/a/b`).
pub fn is_within(child: &Path, root: &Path) -> bool {
    let mut c = child.components();
    for r in root.components() {
        match c.next() {
            Some(x) if x == r => {}
            _ => return false,
        }
    }
    true
}

impl FolderAllowlist {
    /// In-memory list (tests).
    pub fn in_memory() -> Self {
        Self { file: None, folders: Mutex::new(Vec::new()), updated_at: now_ms().into() }
    }

    /// Load from a JSON file. A missing or unreadable file means `No access`.
    pub fn load(file: PathBuf) -> Self {
        let parsed = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<FileFormat>(&b).ok()).unwrap_or_default();
        Self { file: Some(file), folders: Mutex::new(parsed.folders), updated_at: parsed.updated_at.into() }
    }

    /// Time of the last change (ms), for `projects.list` / `folders.changed`.
    pub fn updated_at(&self) -> u64 {
        self.updated_at.load(std::sync::atomic::Ordering::SeqCst)
    }

    fn persist(&self, folders: &[AllowedFolder]) -> Result<(), FolderError> {
        let updated_at = now_ms().max(self.updated_at() + 1);
        self.updated_at.store(updated_at, std::sync::atomic::Ordering::SeqCst);
        let Some(file) = &self.file else { return Ok(()) };
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| FolderError::Storage(e.kind().to_string()))?;
        }
        let body = serde_json::to_vec_pretty(&FileFormat { version: 1, updated_at, folders: folders.to_vec() })
            .map_err(|_| FolderError::Storage("encode".into()))?;
        let tmp = file.with_extension("json.tmp");
        std::fs::write(&tmp, body).map_err(|e| FolderError::Storage(e.kind().to_string()))?;
        std::fs::rename(&tmp, file).map_err(|e| FolderError::Storage(e.kind().to_string()))
    }

    /// A delayed list must never carry the revision of a later removal.
    pub fn snapshot(&self) -> (Vec<AllowedFolder>, u64) {
        let folders = self.folders.lock().unwrap();
        (folders.clone(), self.updated_at())
    }

    pub fn list(&self) -> Vec<AllowedFolder> {
        self.folders.lock().map(|f| f.clone()).unwrap_or_default()
    }

    /// Add a folder picked in the Desktop app. Never call this with a path from the relay.
    pub fn add(&self, picked: &Path) -> Result<AllowedFolder, FolderError> {
        self.add_checked(picked, None, false)
    }

    pub(crate) fn add_checked(&self, picked: &Path, identity: Option<&same_file::Handle>, inherited: bool) -> Result<AllowedFolder, FolderError> {
        self.insert(picked, identity, inherited, None)
    }

    pub fn add_pinned(&self, picked: &Path, pin: (u64, u64)) -> Result<AllowedFolder, FolderError> {
        self.insert(picked, None, false, Some(pin))
    }

    fn insert(&self, picked: &Path, identity: Option<&same_file::Handle>, inherited: bool, pin: Option<(u64, u64)>) -> Result<AllowedFolder, FolderError> {
        let canonical = canonicalize(picked)?;
        if pin.is_some() && canonical != picked { return Err(FolderError::NotAllowed); }
        if let Some(expected) = identity {
            if picked != canonical || &same_file::Handle::from_path(&canonical).map_err(|_| FolderError::NotFound)? != expected {
                return Err(FolderError::NotAllowed);
            }
        }
        if !canonical.is_dir() {
            return Err(FolderError::Invalid("not a folder"));
        }
        if canonical.components().all(|c| matches!(c, Component::RootDir | Component::Prefix(_))) {
            return Err(FolderError::Invalid("the whole disk cannot be allowed"));
        }
        if let Ok(home) = std::fs::canonicalize(super::platform::home_dir()) {
            if canonical == home {
                return Err(FolderError::Invalid("the whole home folder cannot be allowed"));
            }
        }
        let mut folders = self.folders.lock().map_err(|_| FolderError::Storage("poisoned".into()))?;
        let id = folder_id(&canonical);
        if let Some(existing) = folders.iter().find(|f| f.id == id) {
            if pin.is_some() && pin != existing.identity { return Err(FolderError::NotAllowed); }
            return Ok(existing.clone());
        }
        if folders.len() >= MAX_FOLDERS {
            return Err(FolderError::Invalid("too many folders"));
        }
        // A child selected without a new local yes cannot outlive the original grant.
        let parent = if inherited {
            let root = folders.iter().find(|f| f.parent.is_none() && is_within(&canonical, Path::new(&f.path))
                && std::fs::canonicalize(&f.path).is_ok_and(|p| p == Path::new(&f.path))).ok_or(FolderError::NotAllowed)?;
            Some(root.id.clone())
        } else { None };
        let folder = AllowedFolder {
            parent,
            identity: pin,
            id,
            name: canonical.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            path: canonical.to_string_lossy().into_owned(),
            added_at: now_ms(),
        };
        let mut next = folders.clone();
        next.push(folder.clone());
        self.persist(&next)?;
        *folders = next;
        Ok(folder)
    }

    pub fn remove(&self, id: &str) -> Result<bool, FolderError> {
        let mut folders = self.folders.lock().map_err(|_| FolderError::Storage("poisoned".into()))?;
        let next: Vec<_> = folders.iter().filter(|f| f.id != id && f.parent.as_deref() != Some(id)).cloned().collect();
        let removed = next.len() != folders.len();
        if removed {
            self.persist(&next)?;
            *folders = next;
        }
        Ok(removed)
    }

    /// Wipe the list (unpair).
    pub fn clear(&self) -> Result<(), FolderError> {
        let mut folders = self.folders.lock().map_err(|_| FolderError::Storage("poisoned".into()))?;
        self.persist(&[])?;
        folders.clear();
        Ok(())
    }

    /// Resolve a path from the relay. Returns the canonical path when it is inside an allowed
    /// root (the root itself counts). Everything else is `NotAllowed` or `NotFound`.
    pub fn resolve(&self, requested: &str) -> Result<PathBuf, FolderError> {
        if requested.is_empty() || requested.len() > 4096 {
            return Err(FolderError::Invalid("bad path length"));
        }
        let canonical = canonicalize(Path::new(requested))?;
        let folders = self.list();
        let inside = folders.iter().filter(|f| f.parent.is_none()).any(|f| {
            // Re-canonicalise the root: if it was swapped for a symlink, it no longer equals the
            // stored canonical path and must not match.
            match std::fs::canonicalize(&f.path) {
                Ok(root) => root == Path::new(&f.path) && is_within(&canonical, &root),
                Err(_) => false,
            }
        });
        if inside {
            Ok(canonical)
        } else {
            Err(FolderError::NotAllowed)
        }
    }
}

// Unix-only tests (shell scripts, symlinks, process groups). Windows CI runs the rest.
#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn tmp() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn starts_with_no_access() {
        let list = FolderAllowlist::in_memory();
        assert!(list.list().is_empty());
        let dir = tmp();
        assert_eq!(list.resolve(dir.path().to_str().unwrap()), Err(FolderError::NotAllowed));
    }

    #[test]
    fn allows_root_and_children_only() {
        let base = tmp();
        let allowed = base.path().join("allowed");
        let sibling = base.path().join("allowed-not");
        std::fs::create_dir_all(allowed.join("sub")).unwrap();
        std::fs::create_dir_all(&sibling).unwrap();
        let list = FolderAllowlist::in_memory();
        let folder = list.add(&allowed).unwrap();
        assert_eq!(folder.name, "allowed");
        assert!(list.resolve(allowed.to_str().unwrap()).is_ok());
        assert!(list.resolve(allowed.join("sub").to_str().unwrap()).is_ok());
        assert_eq!(list.resolve(sibling.to_str().unwrap()), Err(FolderError::NotAllowed));
        // `..` escape is resolved before the check.
        let escape = format!("{}/sub/../../allowed-not", allowed.display());
        assert_eq!(list.resolve(&escape), Err(FolderError::NotAllowed));
        assert_eq!(list.resolve("relative/path"), Err(FolderError::Invalid("path must be absolute")));
        assert_eq!(list.resolve(allowed.join("missing").to_str().unwrap()), Err(FolderError::NotFound));
        // Adding twice returns the same entry.
        assert_eq!(list.add(&allowed).unwrap().id, folder.id);
        assert_eq!(list.list().len(), 1);
        assert!(list.remove(&folder.id).unwrap());
        assert_eq!(list.resolve(allowed.to_str().unwrap()), Err(FolderError::NotAllowed));
    }

    #[test]
    fn symlink_inside_allowed_folder_cannot_escape() {
        let base = tmp();
        let allowed = base.path().join("allowed");
        let secret = base.path().join("secret");
        std::fs::create_dir_all(&allowed).unwrap();
        std::fs::create_dir_all(&secret).unwrap();
        std::os::unix::fs::symlink(&secret, allowed.join("link")).unwrap();
        let list = FolderAllowlist::in_memory();
        list.add(&allowed).unwrap();
        assert_eq!(list.resolve(allowed.join("link").to_str().unwrap()), Err(FolderError::NotAllowed));
    }

    #[test]
    fn root_swapped_for_symlink_stops_matching() {
        let base = tmp();
        let allowed = base.path().join("allowed");
        let other = base.path().join("other");
        std::fs::create_dir_all(&allowed).unwrap();
        std::fs::create_dir_all(&other).unwrap();
        let list = FolderAllowlist::in_memory();
        list.add(&allowed).unwrap();
        std::fs::remove_dir(&allowed).unwrap();
        std::os::unix::fs::symlink(&other, &allowed).unwrap();
        assert_eq!(list.resolve(allowed.to_str().unwrap()), Err(FolderError::NotAllowed));
        assert_eq!(list.resolve(other.to_str().unwrap()), Err(FolderError::NotAllowed));
    }

    #[test]
    fn picking_a_symlink_stores_its_target() {
        let base = tmp();
        let real = base.path().join("real");
        std::fs::create_dir_all(&real).unwrap();
        std::os::unix::fs::symlink(&real, base.path().join("alias")).unwrap();
        let list = FolderAllowlist::in_memory();
        let folder = list.add(&base.path().join("alias")).unwrap();
        assert_eq!(folder.path, std::fs::canonicalize(&real).unwrap().to_string_lossy());
    }

    #[test]
    fn rejects_too_broad_and_files() {
        let list = FolderAllowlist::in_memory();
        assert!(matches!(list.add(Path::new("/")), Err(FolderError::Invalid(_))));
        let base = tmp();
        let file = base.path().join("f.txt");
        std::fs::write(&file, "x").unwrap();
        assert!(matches!(list.add(&file), Err(FolderError::Invalid(_))));
    }

    #[test]
    fn prefix_check_is_component_wise() {
        assert!(is_within(Path::new("/a/b/c"), Path::new("/a/b")));
        assert!(is_within(Path::new("/a/b"), Path::new("/a/b")));
        assert!(!is_within(Path::new("/a/bc"), Path::new("/a/b")));
        assert!(!is_within(Path::new("/a"), Path::new("/a/b")));
    }

    #[test]
    fn persists_and_reloads() {
        let base = tmp();
        let allowed = base.path().join("allowed");
        std::fs::create_dir_all(&allowed).unwrap();
        let file = base.path().join("state").join("bridge-folders.json");
        let list = FolderAllowlist::load(file.clone());
        let folder = list.add(&allowed).unwrap();
        let reloaded = FolderAllowlist::load(file.clone());
        assert_eq!(reloaded.list(), vec![folder]);
        reloaded.clear().unwrap();
        assert!(FolderAllowlist::load(file).list().is_empty());
    }
}
