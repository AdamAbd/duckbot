//! One git worktree per server and Run (§6.2), on a new branch from
//! `baseRef`. `.duckbot/` is added to the repository's `info/exclude`, so it never shows in
//! `git status`. A per-Run `pre-push` hook (via `core.hooksPath` in the child environment)
//! blocks pushes to the default branch.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

use super::agents::AgentLocator;

const GIT_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitError {
    NotARepo,
    Failed(&'static str),
}

pub struct Git<'a> {
    pub git: PathBuf,
    pub locator: &'a AgentLocator,
}

pub struct Worktree {
    pub repo_root: PathBuf,
    pub path: PathBuf,
    pub branch: String,
    pub hooks_dir: PathBuf,
    pub protected: Vec<String>,
}

impl<'a> Git<'a> {
    pub fn new(locator: &'a AgentLocator) -> Option<Self> {
        let git = locator.find("git")?;
        Some(Self { git, locator })
    }

    async fn run(&self, cwd: &Path, args: &[&str]) -> Result<String, GitError> {
        let mut cmd = Command::new(&self.git);
        cmd.env_clear()
            .envs(self.locator.base_env())
            // Never prompt for credentials, never open an editor.
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_EDITOR", "true")
            .current_dir(cwd)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let child = cmd.spawn().map_err(|_| GitError::Failed("git did not start"))?;
        let out = tokio::time::timeout(GIT_TIMEOUT, child.wait_with_output())
            .await
            .map_err(|_| GitError::Failed("git timed out"))?
            .map_err(|_| GitError::Failed("git failed"))?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
        } else {
            Err(GitError::Failed("git command failed"))
        }
    }

    /// Canonical top-level folder of the repository that contains `dir`.
    pub async fn repo_root(&self, dir: &Path) -> Result<PathBuf, GitError> {
        let top = self
            .run(dir, &["rev-parse", "--show-toplevel"])
            .await
            .map_err(|_| GitError::NotARepo)?;
        std::fs::canonicalize(top).map_err(|_| GitError::NotARepo)
    }

    /// Branch names that a Run must never push to: the remote default branch, the branch checked
    /// out in the main worktree, and `main`/`master`.
    pub async fn protected_branches(&self, root: &Path) -> Vec<String> {
        let mut out = vec!["main".to_string(), "master".to_string()];
        if let Ok(r) = self
            .run(root, &["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"])
            .await
        {
            out.push(r.trim_start_matches("origin/").to_string());
        }
        if let Ok(b) = self.run(root, &["symbolic-ref", "--quiet", "--short", "HEAD"]).await {
            out.push(b);
        }
        out.sort();
        out.dedup();
        out.retain(|b| !b.is_empty());
        out
    }

    pub async fn create(
        &self,
        root: &Path,
        scope: &str,
        run_id: &str,
        branch: &str,
        base_ref: &str,
    ) -> Result<Worktree, GitError> {
        let protected = self.protected_branches(root).await;
        if protected.iter().any(|p| p == branch) {
            return Err(GitError::Failed("branch is the default branch"));
        }
        let common = self.run(root, &["rev-parse", "--git-common-dir"]).await?;
        let common = if Path::new(&common).is_absolute() {
            PathBuf::from(common)
        } else {
            root.join(common)
        };
        ensure_excluded(&common.join("info").join("exclude")).map_err(|_| GitError::Failed("cannot update info/exclude"))?;

        // Different servers can issue the same Run ID for a shared project.
        let base = child_dir(root, ".duckbot")?;
        let base = if scope.is_empty() { base } else { child_dir(&child_dir(&base, "servers")?, scope)? };
        let path = child_dir(&base, "worktrees")?.join(run_id);
        if path.symlink_metadata().is_ok() {
            return Err(GitError::Failed("Run folder already exists"));
        }
        let hooks_dir = child_dir(&child_dir(&base, "hooks")?, run_id)?;
        write_pre_push_hook(&hooks_dir, &protected).map_err(|_| GitError::Failed("cannot write hook"))?;
        // `--` keeps every value positional; branch and baseRef were validated by the protocol layer.
        let path_s = path.to_string_lossy().into_owned();
        if branch.starts_with("duckbot/task_")
            && self
                .run(root, &["show-ref", "--verify", &format!("refs/heads/{branch}")])
                .await
                .is_ok()
        {
            self.run(root, &["worktree", "add", "--quiet", "--", &path_s, branch]).await
        } else {
            self.run(root, &["worktree", "add", "--quiet", "-b", branch, "--", &path_s, base_ref])
                .await
        }
        .map_err(|_| GitError::Failed("git worktree add failed (branch exists or bad baseRef)"))?;
        let path = std::fs::canonicalize(&path).map_err(|_| GitError::Failed("worktree missing"))?;
        Ok(Worktree {
            repo_root: root.to_path_buf(),
            path,
            branch: branch.to_string(),
            hooks_dir,
            protected,
        })
    }

    pub async fn head_commit(&self, wt: &Path) -> Option<String> {
        self.run(wt, &["rev-parse", "--short=12", "HEAD"]).await.ok()
    }

    pub async fn is_clean(&self, wt: &Path) -> bool {
        matches!(self.run(wt, &["status", "--porcelain"]).await, Ok(s) if s.is_empty())
    }

    /// Commit the work an agent left uncommitted, so the Run branch holds it. Coding agents in
    /// headless mode usually edit files without committing. Uses the user's git identity; when none
    /// is set, a Duck Bot identity. Repository hooks are skipped so the work is always saved.
    /// Returns true when a commit was made.
    pub async fn commit_all(&self, wt: &Path, message: &str) -> bool {
        if self.is_clean(wt).await || self.run(wt, &["add", "-A"]).await.is_err() {
            return false;
        }
        let commit = ["commit", "-q", "--no-verify", "-m", message];
        if self.run(wt, &commit).await.is_ok() {
            return true;
        }
        let mut fallback = vec!["-c", "user.name=Duck Bot", "-c", "user.email=bot@duckbot.app"];
        fallback.extend(commit);
        self.run(wt, &fallback).await.is_ok()
    }

    /// Remove the worktree only if it has no uncommitted work. The branch always stays.
    pub async fn remove_if_clean(&self, wt: &Worktree) -> bool {
        if !self.is_clean(&wt.path).await {
            return false;
        }
        let path = wt.path.to_string_lossy().into_owned();
        let removed = self.run(&wt.repo_root, &["worktree", "remove", "--", &path]).await.is_ok();
        if removed {
            let _ = std::fs::remove_dir_all(&wt.hooks_dir);
        }
        removed
    }
}

/// Child environment that points git at the per-Run hooks folder.
pub fn git_env(wt: &Worktree) -> Vec<(String, String)> {
    vec![
        ("GIT_CONFIG_COUNT".into(), "1".into()),
        ("GIT_CONFIG_KEY_0".into(), "core.hooksPath".into()),
        ("GIT_CONFIG_VALUE_0".into(), wt.hooks_dir.to_string_lossy().into_owned()),
        ("GIT_TERMINAL_PROMPT".into(), "0".into()),
    ]
}

// Reject links that redirect a Run to another server's storage.
fn child_dir(parent: &Path, name: &str) -> Result<PathBuf, GitError> {
    let dir = parent.join(name);
    let invalid = GitError::Failed("cannot create Run folder");
    if dir.parent() != Some(parent) || dir.file_name() != Some(name.as_ref()) {
        return Err(invalid);
    }
    if let Err(e) = std::fs::create_dir(&dir) {
        if e.kind() != std::io::ErrorKind::AlreadyExists || !dir.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return Err(invalid);
        }
    }
    Ok(dir)
}

fn ensure_excluded(exclude: &Path) -> std::io::Result<()> {
    let current = std::fs::read_to_string(exclude).unwrap_or_default();
    if current.lines().any(|l| l.trim() == ".duckbot/") {
        return Ok(());
    }
    if let Some(dir) = exclude.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut next = current;
    if !next.is_empty() && !next.ends_with('\n') {
        next.push('\n');
    }
    next.push_str(".duckbot/\n");
    std::fs::write(exclude, next)
}

fn write_pre_push_hook(dir: &Path, protected: &[String]) -> std::io::Result<()> {
    let refs: Vec<String> = protected.iter().map(|b| format!("refs/heads/{b}")).collect();
    let script = format!(
        "#!/bin/sh\n# Duck Bot: a Run may push only its own branch, never the default branch.\nwhile read local_ref local_sha remote_ref remote_sha; do\n  for p in {}; do\n    if [ \"$remote_ref\" = \"$p\" ]; then\n      echo \"duckbot: push_blocked ($remote_ref)\" >&2\n      exit 1\n    fi\n  done\ndone\nexit 0\n",
        refs.join(" ")
    );
    // Publish a new file without following a link left by a previous Run.
    let mut hook = tempfile::NamedTempFile::new_in(dir)?;
    hook.write_all(script.as_bytes())?;
    // Git for Windows runs hooks through its own `sh`: no exec bit there.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        hook.as_file().set_permissions(std::fs::Permissions::from_mode(0o755))?;
    }
    hook.persist(dir.join("pre-push"))?;
    Ok(())
}

// Unix-only tests (shell scripts, symlinks, process groups). Windows CI runs the rest.
#[cfg(all(test, unix))]
pub(crate) mod tests {
    use super::*;

    pub fn init_repo(dir: &Path) {
        let run = |args: &[&str]| {
            let ok = std::process::Command::new("git")
                .args(args)
                .current_dir(dir)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .unwrap()
                .success();
            assert!(ok, "git {args:?}");
        };
        run(&["init", "-q", "-b", "main"]);
        std::fs::write(dir.join("README.md"), "hello\n").unwrap();
        run(&["add", "."]);
        run(&["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init"]);
    }

    pub fn locator() -> AgentLocator {
        AgentLocator::new(vec!["/usr/bin".into(), "/bin".into()], std::env::temp_dir())
    }

    #[tokio::test]
    async fn creates_and_removes_a_worktree() {
        let dir = tempfile::tempdir().unwrap();
        let repo = std::fs::canonicalize(dir.path()).unwrap();
        init_repo(&repo);
        let loc = locator();
        let git = Git::new(&loc).unwrap();
        assert_eq!(git.repo_root(&repo).await.unwrap(), repo);
        let wt = git.create(&repo, "test", "run_t1", "duckbot/run_t1", "HEAD").await.unwrap();
        assert!(wt.path.join("README.md").exists());
        assert!(wt.path.starts_with(repo.join(".duckbot/servers/test/worktrees")));
        assert!(wt.protected.contains(&"main".to_string()));
        let exclude = std::fs::read_to_string(repo.join(".git/info/exclude")).unwrap();
        assert!(exclude.contains(".duckbot/"));
        // The main checkout stays clean.
        assert!(git.is_clean(&repo).await);
        assert!(git.head_commit(&wt.path).await.is_some());
        // Same branch twice fails.
        assert!(git.create(&repo, "test", "run_t2", "duckbot/run_t1", "HEAD").await.is_err());
        // Default branch is refused.
        assert!(git.create(&repo, "test", "run_t3", "main", "HEAD").await.is_err());
        // Dirty worktree stays.
        std::fs::write(wt.path.join("new.txt"), "x").unwrap();
        assert!(!git.remove_if_clean(&wt).await);
        std::fs::remove_file(wt.path.join("new.txt")).unwrap();
        assert!(git.remove_if_clean(&wt).await);
        assert!(!wt.path.exists());
    }

    #[tokio::test]
    async fn a_linked_hook_cannot_replace_another_servers_hook() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().canonicalize().unwrap();
        init_repo(&repo);
        let loc = locator();
        let git = Git::new(&loc).unwrap();
        let first = git.create(&repo, "one", "run_same", "duckbot/one", "HEAD").await.unwrap();
        let original = first.hooks_dir.join("pre-push");
        std::fs::write(&original, "original").unwrap();
        let other = repo.join(".duckbot/servers/two/hooks/run_same");
        std::fs::create_dir_all(&other).unwrap();
        std::os::unix::fs::symlink(&original, other.join("pre-push")).unwrap();
        let second = git.create(&repo, "two", "run_same", "duckbot/two", "HEAD").await.unwrap();
        assert_eq!(std::fs::read_to_string(original).unwrap(), "original");
        assert!(!second.hooks_dir.join("pre-push").is_symlink());
    }

    #[tokio::test]
    async fn commits_leftover_work_on_the_run_branch() {
        let dir = tempfile::tempdir().unwrap();
        let repo = std::fs::canonicalize(dir.path()).unwrap();
        init_repo(&repo);
        let loc = locator();
        let git = Git::new(&loc).unwrap();
        let wt = git.create(&repo, "test", "run_c1", "duckbot/run_c1", "HEAD").await.unwrap();
        let base = git.head_commit(&wt.path).await.unwrap();
        // Nothing to commit: no commit.
        assert!(!git.commit_all(&wt.path, "Duck Bot Run run_c1").await);
        std::fs::write(wt.path.join("NOTE.md"), "x\n").unwrap();
        assert!(git.commit_all(&wt.path, "Duck Bot Run run_c1").await);
        assert_ne!(git.head_commit(&wt.path).await.unwrap(), base);
        assert!(git.is_clean(&wt.path).await);
        // The default branch is untouched.
        assert_eq!(git.head_commit(&repo).await.unwrap(), base);
        assert!(git.remove_if_clean(&wt).await);
    }

    #[tokio::test]
    async fn resumes_task_after_clean_removal() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().canonicalize().unwrap();
        init_repo(&repo);
        let loc = locator();
        let git = Git::new(&loc).unwrap();
        let branch = "duckbot/task_abcd";
        let a = git.create(&repo, "test", "run_first", branch, "HEAD").await.unwrap();
        std::fs::write(a.path.join("note"), "draft").unwrap();
        assert!(git.commit_all(&a.path, "test").await);
        assert!(git.remove_if_clean(&a).await);
        let b = git.create(&repo, "test", "run_next", branch, "HEAD").await.unwrap();
        assert_eq!(std::fs::read_to_string(b.path.join("note")).unwrap(), "draft");
        assert!(!repo.join("note").exists());
    }

    #[tokio::test]
    async fn not_a_repo() {
        let dir = tempfile::tempdir().unwrap();
        let loc = locator();
        let git = Git::new(&loc).unwrap();
        assert_eq!(git.repo_root(dir.path()).await, Err(GitError::NotARepo));
    }

    #[tokio::test]
    async fn pre_push_hook_blocks_default_branch() {
        let dir = tempfile::tempdir().unwrap();
        let repo = std::fs::canonicalize(dir.path()).unwrap();
        init_repo(&repo);
        let remote = tempfile::tempdir().unwrap();
        std::process::Command::new("git")
            .args(["init", "-q", "--bare"])
            .current_dir(remote.path())
            .status()
            .unwrap();
        std::process::Command::new("git")
            .args(["remote", "add", "origin", remote.path().to_str().unwrap()])
            .current_dir(&repo)
            .status()
            .unwrap();
        let loc = locator();
        let git = Git::new(&loc).unwrap();
        let wt = git.create(&repo, "test", "run_p1", "duckbot/run_p1", "HEAD").await.unwrap();
        let push = |refspec: &str| {
            std::process::Command::new("git")
                .args(["push", "-q", "origin", refspec])
                .current_dir(&wt.path)
                .env_clear()
                .env("PATH", "/usr/bin:/bin")
                .env("HOME", wt.path.to_str().unwrap())
                .envs(git_env(&wt))
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .unwrap()
                .success()
        };
        assert!(!push("HEAD:refs/heads/main"), "push to main must be blocked");
        assert!(push("HEAD:refs/heads/duckbot/run_p1"), "push to the Run branch works");
    }
}
