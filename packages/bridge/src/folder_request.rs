//! Only a local answer can arm a request for new access. No path comes from the WebView.
use super::folders::{canonicalize, FolderAllowlist};
use super::platform::home_dir;
use same_file::Handle;
use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

const DAY: u64 = 86_400_000;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub id: String,
    pub path: String,
    pub surface: String,
    pub created_at: u64,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum Command {
    Show { desktop_id: String, id: String, path: String, surface: String, created_at: u64 },
    Cancel { desktop_id: String, id: String },
    Commit { desktop_id: String, id: String },
}

pub struct Pending {
    pub desktop: String,
    pub question: Question,
    identity: Handle,
    pub armed: bool,
    inherited: bool,
}

fn resolve(input: &str) -> Option<PathBuf> {
    if input.len() > 4096 || input.chars().any(|c| c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) {
        return None;
    }
    let home = canonicalize(&home_dir()).ok()?;
    #[cfg(windows)]
    if !matches!(Path::new(input).components().next(), Some(Component::Prefix(p))
        if matches!(p.kind(), std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_))) && !input.starts_with("~/") {
        return None;
    }
    let path = match input.strip_prefix("~/") {
        Some(relative) if !Path::new(relative).is_absolute() => home.join(relative),
        Some(_) => return None,
        None => PathBuf::from(input),
    };
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return None;
    }
    // Do not follow a link, junction or mount alias to a different project.
    if path.ancestors().any(|p| std::fs::symlink_metadata(p).map_or(true, |m| m.is_symlink())) {
        return None;
    }
    let real = canonicalize(&path).ok()?;
    if !real.is_dir() || real.parent().is_none() || home.starts_with(&real) || real.to_str()?.len() > 1024 {
        return None;
    }
    Some(real)
}

impl Pending {
    pub fn new(desktop: String, mut question: Question, folders: &FolderAllowlist, now: u64) -> Option<Self> {
        if question.id.len() != 36 || !matches!(question.surface.as_str(), "web" | "mobile" | "desktop")
            || now.checked_sub(question.created_at)? >= DAY {
            return None;
        }
        let path = resolve(&question.path)?;
        question.path = path.to_str()?.to_owned();
        let identity = Handle::from_path(&path).ok()?;
        let inherited = folders.resolve(&question.path).is_ok();
        Some(Self { desktop, question, identity, armed: inherited, inherited })
    }

    pub fn current(&self, desktop: &str, id: &str, now: u64) -> bool {
        self.desktop == desktop && self.question.id == id
            && now.checked_sub(self.question.created_at).is_some_and(|age| age < DAY)
    }

    pub fn grant(self, folders: &FolderAllowlist) -> bool {
        if !self.armed { return false; }
        let Some(path) = resolve(&self.question.path) else { return false };
        if path != Path::new(&self.question.path) { return false; }
        folders.add_checked(&path, Some(&self.identity), self.inherited).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(path: &Path, list: &FolderAllowlist) -> Option<Pending> {
        Pending::new("desk".into(), Question {
            path: path.to_str().unwrap().into(), id: "a".repeat(36), surface: "web".into(), created_at: 10
        }, list, 11)
    }

    #[test]
    fn no_grant_for_a_replaced_folder_or_a_stale_question() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let path = root.join("site");
        std::fs::create_dir(&path).unwrap();
        let list = FolderAllowlist::in_memory();
        let mut pending = ask(&path, &list).unwrap();
        assert!(!pending.current("other", &pending.question.id, 11));
        assert!(!pending.current("desk", &pending.question.id, DAY + 10));
        assert!(resolve("~/" ).is_none());
        assert!(resolve("/").is_none());
        assert!(!pending.armed);
        pending.armed = true;
        std::fs::rename(&path, root.join("old")).unwrap();
        std::fs::create_dir(&path).unwrap();
        assert!(!pending.grant(&list));
        assert!(list.list().is_empty());
        let parent = list.add(&root).unwrap();
        assert!(ask(&path, &list).unwrap().grant(&list));
        list.remove(&parent.id).unwrap();
        assert!(list.resolve(path.to_str().unwrap()).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_link_outside_the_project() {
        let tmp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let list = FolderAllowlist::in_memory();
        list.add(tmp.path()).unwrap();
        let link = tmp.path().canonicalize().unwrap().join("link");
        std::os::unix::fs::symlink(outside.path(), &link).unwrap();
        assert!(ask(&link, &list).is_none());
    }
}
