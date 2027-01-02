//! Build a fresh root in the worker's private mount namespace. No host root or home bind.
use super::{
    accounts::{self, Accounts},
    launcher::{check, Grant, UNSAFE},
};
use std::{
    ffi::CString,
    fs::{self, File},
    io,
    os::{
        fd::AsRawFd,
        unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt},
    },
    path::Path,
    ptr,
};

const SAFE: libc::c_ulong = libc::MS_NOSUID | libc::MS_NODEV;
fn refuse() -> io::Error {
    io::Error::other(UNSAFE)
}

fn mount(src: &str, dest: &str, kind: &str, flags: libc::c_ulong) -> io::Result<()> {
    let (s, d, t) = (CString::new(src)?, CString::new(dest)?, CString::new(kind)?);
    unsafe {
        check(libc::mount(
            s.as_ptr(),
            d.as_ptr(),
            t.as_ptr(),
            flags,
            ptr::null(),
        ))
    }
}

fn bind(src: &str, dest: &str, flags: libc::c_ulong) -> io::Result<()> {
    mount(src, dest, "", libc::MS_BIND)?;
    mount(
        "",
        dest,
        "",
        libc::MS_REMOUNT | libc::MS_BIND | libc::MS_NOSUID | flags,
    )
}

pub fn valid(path: &Path) -> bool {
    path.is_absolute()
        && path.parent().is_some()
        && path.as_os_str().len() <= 1024
        && ![
            "/usr",
            "/lib",
            "/lib64",
            "/bin",
            "/sbin",
            "/root",
            "/etc",
            "/proc",
            "/dev",
            "/sys",
            "/run",
            "/var/lib/duckbot",
        ]
        .iter()
        .any(|p| path.starts_with(p))
        && path != Path::new("/tmp")
        && !path.starts_with("/tmp/home")
        && path != Path::new("/home")
        && !path
            .as_os_str()
            .as_encoded_bytes()
            .iter()
            .any(u8::is_ascii_control)
}

fn pin(g: &Grant, ids: Accounts) -> io::Result<File> {
    let path = Path::new(&g.path);
    if !valid(path) || path.canonicalize()?.as_os_str() != path.as_os_str() {
        return Err(refuse());
    }
    let dir = File::options()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_DIRECTORY)
        .open(path)?;
    let m = dir.metadata()?;
    if (m.dev(), m.ino()) != g.identity || m.uid() != ids.run || m.mode() & 0o700 != 0o700 {
        return Err(refuse());
    }
    Ok(dir)
}

// A pre-existing hard link or local socket could import data or services from another checkout.
fn inspect(root: &Path) -> io::Result<()> {
    let mut dirs = vec![root.to_path_buf()];
    while let Some(dir) = dirs.pop() {
        for entry in fs::read_dir(dir)? {
            let e = entry?;
            let m = e.metadata()?;
            if m.is_dir() {
                dirs.push(e.path());
            } else if m.nlink() != 1 || !(m.is_file() || m.is_symlink()) {
                return Err(refuse());
            }
        }
    }
    Ok(())
}

pub fn trusted(path: &Path) -> bool {
    let secure = |p: &Path| {
        p.ancestors().all(|a| {
            a.metadata()
                .is_ok_and(|m| m.uid() == 0 && m.mode() & 0o022 == 0)
        })
    };
    secure(path)
        && path
            .canonicalize()
            .is_ok_and(|p| p.starts_with("/usr") && secure(&p))
}

pub fn enter(ids: Accounts, grant: Option<&Grant>) -> io::Result<()> {
    // Never inherit a session keyring from sudo. A kernel without keys has nothing to detach.
    const JOIN_SESSION_KEYRING: libc::c_int = 1;
    let ring = unsafe {
        libc::syscall(
            libc::SYS_keyctl,
            JOIN_SESSION_KEYRING,
            ptr::null::<libc::c_char>(),
            0,
            0,
            0,
        )
    };
    if ring < 0 && io::Error::last_os_error().raw_os_error() != Some(libc::ENOSYS) {
        return Err(refuse());
    }
    let pinned = grant.map(|g| pin(g, ids)).transpose()?;
    mount("", "/", "", libc::MS_REC | libc::MS_PRIVATE)?;
    mount("tmpfs", "/tmp", "tmpfs", SAFE)?;
    std::env::set_current_dir("/tmp")?;
    fs::set_permissions(".", fs::Permissions::from_mode(0o755))?;
    for name in ["usr", "proc", "dev", "etc", "tmp"] {
        fs::create_dir(name)?;
        fs::set_permissions(name, fs::Permissions::from_mode(0o755))?;
    }
    bind("/usr", "usr", libc::MS_RDONLY | libc::MS_NODEV)?;
    if Path::new("/usr/local/bin").is_dir() {
        bind(
            "/usr/local/bin",
            "usr/local/bin",
            libc::MS_RDONLY | libc::MS_NODEV,
        )?;
    }
    for name in ["bin", "sbin", "lib", "lib64"] {
        if Path::new(&format!("/{name}")).exists() {
            std::os::unix::fs::symlink(format!("usr/{name}"), name)?;
        }
    }
    for name in ["null", "zero", "random", "urandom"] {
        let file = format!("dev/{name}");
        File::create(&file)?;
        bind(&format!("/{file}"), &file, libc::MS_NOEXEC)?;
    }
    std::os::unix::fs::symlink("/proc/self/fd", "dev/fd")?;
    for name in ["resolv.conf", "hosts", "ssl/certs/ca-certificates.crt"] {
        let dest = format!("etc/{name}");
        if Path::new(&format!("/{dest}")).is_file() {
            let body = fs::read(format!("/{dest}"))?;
            fs::create_dir_all(Path::new(&dest).parent().unwrap())?;
            fs::write(&dest, body)?;
            fs::set_permissions(dest, fs::Permissions::from_mode(0o644))?;
        }
    }
    fs::write(
        "etc/passwd",
        format!(
            "duckbot-run:x:{}:{}::/tmp/home:/bin/sh\n",
            ids.run, ids.group
        ),
    )?;
    fs::set_permissions("etc/passwd", fs::Permissions::from_mode(0o644))?;
    mount(
        "proc",
        "proc",
        "proc",
        SAFE | libc::MS_NOEXEC | libc::MS_RDONLY,
    )?;
    for dir in ["etc/ssl", "etc/ssl/certs"] {
        if Path::new(dir).is_dir() {
            fs::set_permissions(dir, fs::Permissions::from_mode(0o755))?;
        }
    }
    if let (Some(g), Some(dir)) = (grant, pinned) {
        let dest = &g.path[1..];
        // All ancestors are new directories. Never create a mount target in a host bind.
        for component in Path::new(dest)
            .ancestors()
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .skip(1)
        {
            if component != Path::new("tmp") {
                fs::create_dir(component)?;
                fs::set_permissions(component, fs::Permissions::from_mode(0o755))?;
            }
        }
        bind(
            &format!("/proc/self/fd/{}", dir.as_raw_fd()),
            dest,
            libc::MS_NODEV,
        )?;
    }
    fs::set_permissions("tmp", fs::Permissions::from_mode(0o1777))?;
    unsafe {
        check(libc::chroot(c".".as_ptr()))?;
        std::env::set_current_dir("/")?;
        check(libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0))?;
        for cap in 0..=63 {
            if libc::prctl(libc::PR_CAPBSET_READ, cap) < 0 {
                if io::Error::last_os_error().raw_os_error() == Some(libc::EINVAL) {
                    break;
                }
                return Err(refuse());
            }
            check(libc::prctl(libc::PR_CAPBSET_DROP, cap))?;
        }
        check(libc::setrlimit(
            libc::RLIMIT_CORE,
            &libc::rlimit {
                rlim_cur: 0,
                rlim_max: 0,
            },
        ))?;
    }
    accounts::drop_to(ids.run, ids.group)?;
    unsafe {
        check(libc::prctl(libc::PR_SET_DUMPABLE, 0))?;
    }
    let status = fs::read_to_string("/proc/self/status")?;
    if std::process::id() != 1
        || status
            .lines()
            .filter(|r| r.starts_with("Cap"))
            .any(|r| r.split_whitespace().nth(1) != Some("0000000000000000"))
    {
        return Err(refuse());
    }
    if let Some(g) = grant {
        inspect(Path::new(&g.path))?;
    }
    fs::create_dir("/tmp/home")?;
    std::env::set_var("USER", "duckbot-run");
    std::env::set_var("HOME", "/tmp/home");
    Ok(())
}
