//! Build a fresh root in the worker's private mount namespace. No host root or home bind.
use super::{
    accounts::{self, Accounts},
    launcher::{check, Grant, UNSAFE},
};
use std::{
    collections::HashMap,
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
    let options = if kind == "tmpfs" {
        // Keep all three simultaneous Runs below one fifth of host memory for tmpfs.
        let kib = fs::read_to_string("/proc/meminfo")?
            .lines()
            .find_map(|line| {
                line.strip_prefix("MemTotal:")?
                    .split_whitespace()
                    .next()?
                    .parse::<u64>()
                    .ok()
            })
            .ok_or_else(refuse)?;
        let mib = (kib / 16384).min(1024);
        if mib == 0 {
            return Err(refuse());
        }
        Some(CString::new(format!(
            "size={mib}m,nr_inodes={}",
            mib * 256
        ))?)
    } else {
        None
    };
    let (s, d, t) = (CString::new(src)?, CString::new(dest)?, CString::new(kind)?);
    unsafe {
        check(libc::mount(
            s.as_ptr(),
            d.as_ptr(),
            t.as_ptr(),
            flags,
            options
                .as_ref()
                .map_or(ptr::null(), |opt| opt.as_ptr().cast()),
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
            super::storage::ROOT,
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

// Count every directory entry without following symlinks. A package store can use
// hard links inside the checkout. An unaccounted link reaches outside the grant.
pub fn inspect(root: &Path) -> io::Result<()> {
    let unsafe_entry = |path: &Path, reason: &str| {
        let relative = path.strip_prefix(root).unwrap_or(path).to_string_lossy();
        let name: String = relative
            .chars()
            .flat_map(char::escape_debug)
            .take(145)
            .collect();
        io::Error::other(format!("{reason}: {name}"))
    };
    let mut links = HashMap::new();
    let mut dirs = vec![root.to_path_buf()];
    while let Some(dir) = dirs.pop() {
        let entries = fs::read_dir(&dir).map_err(|_| unsafe_entry(&dir, "Cannot read folder"))?;
        for entry in entries {
            let e = entry.map_err(|_| unsafe_entry(&dir, "Cannot read entry"))?;
            let m = e
                .metadata()
                .map_err(|_| unsafe_entry(&e.path(), "Cannot check entry"))?;
            if m.is_dir() {
                dirs.push(e.path());
                continue;
            }
            if !(m.is_file() || m.is_symlink()) && m.uid() != unsafe { libc::getuid() } {
                return Err(unsafe_entry(
                    &e.path(),
                    "Special file belongs to another account",
                ));
            }
            if m.nlink() > 1 {
                let (remaining, _) = links
                    .entry((m.dev(), m.ino()))
                    .or_insert_with(|| (m.nlink(), e.path()));
                *remaining = remaining
                    .checked_sub(1)
                    .ok_or_else(|| unsafe_entry(&e.path(), "Link count changed"))?;
            }
        }
    }
    if let Some((_, path)) = links
        .values()
        .filter(|(n, _)| *n != 0)
        .min_by_key(|(_, p)| p)
    {
        return Err(unsafe_entry(path, "Hard link outside the checkout"));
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

pub fn enter(ids: Accounts, grant: Option<&Grant>, home: &str) -> io::Result<()> {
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
    for name in ["null", "zero", "full", "tty", "random", "urandom"] {
        let file = format!("dev/{name}");
        File::create(&file)?;
        bind(&format!("/{file}"), &file, libc::MS_NOEXEC)?;
    }
    std::os::unix::fs::symlink("/proc/self/fd", "dev/fd")?;
    // Copy only public system data. Never expose /etc as a whole.
    if Path::new("/etc/alternatives").is_dir() {
        fs::create_dir("etc/alternatives")?;
        bind(
            "/etc/alternatives",
            "etc/alternatives",
            libc::MS_RDONLY | libc::MS_NODEV | libc::MS_NOEXEC,
        )?;
    }
    for name in [
        "resolv.conf",
        "hosts",
        "ld.so.cache",
        "localtime",
        "nsswitch.conf",
        "ssl/certs/ca-certificates.crt",
        "ssl/cert.pem",
        "pki/tls/certs/ca-bundle.crt",
        "pki/tls/cert.pem",
        "pki/ca-trust/extracted/pem/tls-ca-bundle.pem",
    ] {
        let dest = format!("etc/{name}");
        let source = format!("/{dest}");
        if !Path::new(&source).is_file() {
            continue;
        }
        let file = File::open(source)?;
        let meta = file.metadata()?;
        if !meta.is_file() || meta.uid() != 0 || meta.mode() & 0o026 != 0o004 {
            continue;
        }
        let parent = Path::new(&dest).parent().unwrap();
        fs::create_dir_all(parent)?;
        for dir in parent.ancestors().take_while(|d| !d.as_os_str().is_empty()) {
            fs::set_permissions(dir, fs::Permissions::from_mode(0o755))?;
        }
        let mut output = File::create(&dest)?;
        io::copy(&mut &file, &mut output)?;
        output.set_permissions(fs::Permissions::from_mode(0o644))?;
    }
    fs::write(
        "etc/passwd",
        format!(
            "duckbot-run:x:{}:{}::/tmp/home:/bin/sh\n",
            ids.run, ids.group
        ),
    )?;
    fs::set_permissions("etc/passwd", fs::Permissions::from_mode(0o644))?;
    mount("proc", "proc", "proc", SAFE | libc::MS_NOEXEC)?;
    // Bubblewrap needs an unobstructed procfs for its nested PID namespace.
    // Kernel controls still require privileges in the initial user namespace.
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
    fs::create_dir("tmp/home")?;
    bind(home, "tmp/home", libc::MS_NODEV)?;
    fs::set_permissions("tmp", fs::Permissions::from_mode(0o1777))?;
    unsafe {
        // Stack the old root on the new mount and detach it through the old cwd.
        // Unlike chroot, this lets the vendor create a nested user namespace.
        check(libc::syscall(libc::SYS_pivot_root, c".".as_ptr(), c".".as_ptr()) as i32)?;
        check(libc::umount2(c".".as_ptr(), libc::MNT_DETACH))?;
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
        // Linux counts tasks across all processes with the same real UID.
        check(libc::setrlimit(
            libc::RLIMIT_NPROC,
            &libc::rlimit {
                rlim_cur: 512,
                rlim_max: 512,
            },
        ))?;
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
    fs::create_dir("/tmp/home/tmp")?;
    std::env::set_var("TMPDIR", "/tmp/home/tmp");
    std::env::set_var("USER", "duckbot-run");
    std::env::set_var("HOME", "/tmp/home");
    Ok(())
}
