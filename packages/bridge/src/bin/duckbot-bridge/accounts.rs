//! Run before starting threads. Only account creation and the private directory need root.
use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{chown, DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::Path;
use std::process::Command;

pub const HOME: &str = "/var/lib/duckbot";
const OWNER: &str = "/var/lib/duckbot-accounts";
const BRIDGE: &str = "duckbot-bridge";
const RUN: &str = "duckbot-run";

fn account(name: &str, home: &str, create: bool) -> io::Result<(u32, u32)> {
    if create
        && !Command::new("/usr/sbin/useradd")
            .args([
                "--system",
                "--user-group",
                "--home-dir",
                home,
                "--no-create-home",
                "--shell",
                "/usr/sbin/nologin",
                name,
            ])
            .env_clear()
            .env("PATH", "/usr/sbin:/usr/bin")
            .output()?
            .status
            .success()
    {
        return Err(io::Error::other("account creation failed"));
    }
    let passwd = fs::read_to_string("/etc/passwd")?;
    for row in passwd.lines() {
        if let [user, _, uid, gid, _, dir, "/usr/sbin/nologin"] =
            row.split(':').collect::<Vec<_>>()[..]
        {
            if user == name && dir == home {
                if let (Ok(uid @ 1..), Ok(gid @ 1..)) = (uid.parse(), gid.parse()) {
                    return Ok((uid, gid));
                }
            }
        }
    }
    Err(io::Error::other("invalid service account"))
}

pub fn enter(setup: bool) -> io::Result<bool> {
    // SAFETY: this process has no other threads. Never restore root or inherit its groups.
    unsafe {
        libc::umask(0o077);
    }
    let home = Path::new(HOME);
    let create = match fs::symlink_metadata(OWNER) {
        Ok(meta)
            if meta.is_file()
                && meta.uid() == 0
                && meta.nlink() == 1
                && meta.mode() & 0o7777 == 0o600 =>
        {
            false
        }
        Ok(_) => return Err(io::Error::other("invalid account record")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => true,
        Err(e) => return Err(e),
    };
    if create {
        // An interrupted setup has no reliable proof of ownership. Never adopt its accounts.
        match home.symlink_metadata() {
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            _ => return Err(io::Error::other("unrecognized directory")),
        }
        for path in ["/etc/passwd", "/etc/group"] {
            if fs::read_to_string(path)?
                .lines()
                .any(|row| matches!(row.split(':').next(), Some(BRIDGE | RUN)))
            {
                return Err(io::Error::other("account name in use"));
            }
        }
        if !setup {
            return Ok(false);
        }
    }
    let (uid, gid) = account(BRIDGE, HOME, create)?;
    let (run, group) = account(RUN, "/nonexistent", create)?;
    let identity = format!("{uid}:{gid}:{run}:{group}");
    if create {
        let mut owner = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(OWNER)?;
        owner.write_all(identity.as_bytes())?;
        DirBuilder::new().mode(0o700).create(home)?;
        chown(home, Some(uid), Some(gid))?;
    }
    let dir = home.symlink_metadata()?;
    if !dir.is_dir()
        || dir.gid() != gid
        || dir.uid() != uid
        || dir.mode() & 0o7777 != 0o700
        || uid == run
        || gid == group
        || fs::read_to_string(OWNER)? != identity
    {
        return Err(io::Error::other("unsafe account"));
    }
    unsafe {
        if libc::setgroups(0, std::ptr::null()) != 0
            || libc::setgid(gid) != 0
            || libc::setuid(uid) != 0
        {
            return Err(io::Error::last_os_error());
        }
    }
    std::env::set_current_dir(home)?;
    for (key, _) in std::env::vars_os() {
        std::env::remove_var(key);
    }
    std::env::set_var("HOME", HOME);
    std::env::set_var("USER", BRIDGE);
    std::env::set_var("XDG_RUNTIME_DIR", format!("/run/user/{uid}"));
    std::env::set_var(
        "DBUS_SESSION_BUS_ADDRESS",
        format!("unix:path=/run/user/{uid}/bus"),
    );
    Ok(true)
}
