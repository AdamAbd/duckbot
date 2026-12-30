//! M8 platform seams for the Bridge (macOS, Windows, Linux). Pure helpers are unit tested on every
//! host; the `cfg` branches are compiled only on their own target.
//!
//! - Binary lookup: Unix needs an exec bit; Windows tries `PATHEXT` (`.exe`, `.cmd`, `.bat`).
//!   npm installs Coding Agents on Windows as `.cmd` wrappers (`claude.cmd`), so `.cmd` must resolve.
//! - Process tree: Unix runs each Coding Agent in its own process group (`killpg`); Windows uses a
//!   new process group and `taskkill /T` for the whole tree.

use std::path::{Path, PathBuf};

/// Default `PATHEXT` when the variable is missing (Windows order).
pub const DEFAULT_PATHEXT: &str = ".COM;.EXE;.BAT;.CMD";

/// File names to try for `name`. On Windows a bare name gets each `PATHEXT` extension (lowercase,
/// `.exe` and `.cmd` first); a name that already has one of them is tried as is.
pub fn executable_candidates(name: &str, windows: bool, pathext: Option<&str>) -> Vec<String> {
    if !windows {
        return vec![name.to_string()];
    }
    let exts: Vec<String> = pathext
        .unwrap_or(DEFAULT_PATHEXT)
        .split(';')
        .map(|e| e.trim().to_ascii_lowercase())
        .filter(|e| e.starts_with('.') && e.len() > 1)
        .collect();
    let lower = name.to_ascii_lowercase();
    if exts.iter().any(|e| lower.ends_with(e.as_str())) {
        return vec![name.to_string()];
    }
    let mut ordered: Vec<String> = Vec::new();
    for preferred in [".exe", ".cmd"] {
        if exts.iter().any(|e| e == preferred) {
            ordered.push(preferred.to_string());
        }
    }
    for e in exts {
        if !ordered.contains(&e) {
            ordered.push(e);
        }
    }
    ordered.into_iter().map(|e| format!("{name}{e}")).collect()
}

/// True for a batch wrapper that Windows runs through `cmd.exe`.
pub fn is_batch_wrapper(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(),
        Some("cmd") | Some("bat")
    )
}

/// Executable file check for this OS.
pub fn is_executable(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else { return false };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// Home folder: `HOME` on Unix, `USERPROFILE` on Windows.
pub fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(if cfg!(windows) { "C:\\" } else { "/" }))
}

/// Usual install folders of Coding Agents for this OS (after `PATH`).
pub fn install_dirs(home: &Path) -> Vec<PathBuf> {
    if cfg!(windows) {
        let mut dirs = Vec::new();
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("npm"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local);
            dirs.push(local.join("Programs"));
            dirs.push(local.join("Volta").join("bin"));
        }
        for d in [".local\\bin", ".bun\\bin", ".cargo\\bin", ".claude\\local"] {
            dirs.push(home.join(d));
        }
        return dirs;
    }
    let mut dirs: Vec<PathBuf> = [".local/bin", ".claude/local", ".npm-global/bin", ".bun/bin", ".volta/bin", ".cargo/bin", ".antigravity/bin"]
        .iter()
        .map(|d| home.join(d))
        .collect();
    for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
        dirs.push(PathBuf::from(d));
    }
    dirs
}

/// Extra variables a child needs on Windows to start at all (`cmd.exe`, Node). No secrets.
pub const WINDOWS_ENV_KEYS: &[&str] = &[
    "SYSTEMROOT",
    "SYSTEMDRIVE",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAMDATA",
    "PROGRAMFILES",
    "TEMP",
    "TMP",
    "USERNAME",
];

/// Put the child in its own process group (Unix) or a new process group (Windows).
pub fn own_process_group(cmd: &mut tokio::process::Command) {
    #[cfg(unix)]
    {
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }
}

/// Stop the whole process tree of `pid`. `force` = SIGKILL / `taskkill /F`.
pub fn kill_tree(pid: u32, force: bool) {
    if pid <= 1 {
        return;
    }
    #[cfg(unix)]
    {
        let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
        // SAFETY: plain syscall; pid is the child's own process group id (`process_group(0)`).
        unsafe {
            libc::killpg(pid as i32, signal);
        }
    }
    #[cfg(windows)]
    {
        let mut c = std::process::Command::new("taskkill");
        c.args(["/PID", &pid.to_string(), "/T"]);
        if force {
            c.arg("/F");
        }
        let _ = c.stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unix_names_are_used_as_is() {
        assert_eq!(executable_candidates("claude", false, None), vec!["claude"]);
    }

    #[test]
    fn windows_tries_exe_then_cmd_then_the_rest_of_pathext() {
        assert_eq!(
            executable_candidates("claude", true, Some(".COM;.EXE;.BAT;.CMD;.VBS;.JS")),
            vec!["claude.exe", "claude.cmd", "claude.com", "claude.bat", "claude.vbs", "claude.js"]
        );
        assert_eq!(executable_candidates("codex", true, None), vec!["codex.exe", "codex.cmd", "codex.com", "codex.bat"]);
        assert_eq!(executable_candidates("agy.CMD", true, None), vec!["agy.CMD"]);
        assert_eq!(executable_candidates("x", true, Some(";;bad;.EXE")), vec!["x.exe"]);
    }

    #[test]
    fn batch_wrappers_are_detected() {
        assert!(is_batch_wrapper(Path::new("C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd")));
        assert!(is_batch_wrapper(Path::new("run.BAT")));
        assert!(!is_batch_wrapper(Path::new("claude.exe")));
        assert!(!is_batch_wrapper(Path::new("claude")));
    }

    #[test]
    fn install_dirs_are_absolute_on_this_os() {
        let dirs = install_dirs(Path::new(if cfg!(windows) { "C:\\Users\\a" } else { "/home/a" }));
        assert!(!dirs.is_empty());
        assert!(dirs.iter().all(|d| d.is_absolute()));
    }
}
