//! Single-threaded root launcher. It never parses a Run, prompt, environment or program name.
use super::{
    accounts::{self, Accounts},
    sandbox,
    storage::{self, Scratch},
    worker,
};
use std::{
    fs::File,
    io::{self, Read, Write},
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::net::{UnixListener, UnixStream},
    },
    time::Duration,
};

pub const UNSAFE: &str = "Run protection unavailable. Check the accounts, folder, launcher and Linux mount and PID namespaces.";

pub fn check(rc: i32) -> io::Result<()> {
    if rc < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn peer(stream: &UnixStream) -> io::Result<libc::ucred> {
    let mut cred = libc::ucred {
        pid: 0,
        uid: 0,
        gid: 0,
    };
    let mut size = size_of_val(&cred) as libc::socklen_t;
    unsafe {
        check(libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&mut cred as *mut libc::ucred).cast(),
            &mut size,
        ))?;
    }
    Ok(cred)
}

fn address(pid: i32) -> String {
    format!("{}/launch-{pid}", accounts::HOME)
}

pub struct Launcher(i32);

impl Drop for Launcher {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(address(self.0));
    }
}

impl Launcher {
    // Called before the Bridge starts any threads or reads the key.
    pub fn start(ids: Accounts) -> io::Result<Self> {
        let parent = std::process::id() as i32;
        // Only the key owner can search the parent directory. Never follow or chmod a socket path.
        let path = address(parent);
        if std::fs::symlink_metadata(&path)
            .is_ok_and(|m| std::os::unix::fs::FileTypeExt::is_socket(&m.file_type()))
        {
            std::fs::remove_file(&path)?;
        }
        let mask = unsafe { libc::umask(0o555) };
        let bound = UnixListener::bind(path);
        unsafe {
            libc::umask(mask);
        }
        let listener = bound?;
        // A downgraded parent cannot reliably signal a root child. Watch the original
        // process itself, including SIGKILL and PID reuse, through a kernel handle.
        let owner = unsafe {
            let fd = libc::syscall(libc::SYS_pidfd_open, parent, 0) as i32;
            check(fd)?;
            File::from_raw_fd(fd)
        };
        unsafe {
            let pid = libc::fork();
            check(pid)?;
            if pid == 0 {
                // A bound socket reports the credentials of its creator.
                let _ = serve(listener, parent, owner, ids);
                libc::_exit(1);
            }
            Ok(Self(parent))
        }
    }

    pub fn connect(&self, grant: Option<&Grant>) -> io::Result<UnixStream> {
        let mut stream = UnixStream::connect(address(self.0))?;
        let cred = peer(&stream)?;
        if cred.uid != 0 || cred.pid != self.0 {
            return Err(io::Error::other(UNSAFE));
        }
        stream.set_write_timeout(Some(Duration::from_secs(2)))?;
        let body = serde_json::to_vec(&grant)?;
        if body.len() > 4096 {
            return Err(io::Error::other(UNSAFE));
        }
        stream.write_all(&(body.len() as u16).to_be_bytes())?;
        stream.write_all(&body)?;
        stream.set_write_timeout(None)?;
        // Pairing checks kernel support before the async runtime starts.
        if grant.is_none() {
            stream.set_read_timeout(Some(Duration::from_secs(5)))?;
            let mut ready = [0; 2];
            stream.read_exact(&mut ready)?;
            if ready != [0; 2] {
                return Err(io::Error::other(UNSAFE));
            }
            stream.set_read_timeout(None)?;
        }
        Ok(stream)
    }
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Grant {
    pub path: String,
    pub identity: (u64, u64),
}

fn serve(listener: UnixListener, parent: i32, owner: File, ids: Accounts) -> io::Result<()> {
    unsafe {
        if libc::getppid() != parent {
            return Ok(());
        }
        // Children must remain waitable until we reap them. Never signal a recycled PID.
        if libc::signal(libc::SIGCHLD, libc::SIG_DFL) == libc::SIG_ERR {
            return Err(io::Error::last_os_error());
        }
        check(libc::setgroups(0, std::ptr::null()))?;
        let null = File::options().read(true).write(true).open("/dev/null")?;
        for fd in 0..3 {
            check(libc::dup2(null.as_raw_fd(), fd))?;
        }
        check(libc::setsid())?;
    }
    std::env::set_current_dir("/")?;
    for (key, _) in std::env::vars_os() {
        std::env::remove_var(key);
    }
    let alive = unsafe {
        let fd = libc::syscall(libc::SYS_pidfd_open, libc::getpid(), 0) as i32;
        check(fd)?;
        File::from_raw_fd(fd)
    };
    storage::recover()?;
    let mut children: Vec<(i32, UnixStream, Scratch)> = vec![];
    loop {
        let mut poll = [
            libc::pollfd {
                fd: listener.as_raw_fd(),
                events: libc::POLLIN,
                revents: 0,
            },
            libc::pollfd {
                fd: owner.as_raw_fd(),
                events: libc::POLLIN,
                revents: 0,
            },
        ];
        let rc = unsafe { libc::poll(poll.as_mut_ptr(), 2, 50) };
        if rc < 0 && io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
            return Err(io::Error::last_os_error());
        }
        let exiting = poll[1].revents != 0;
        children.retain(|(pid, stream, _)| unsafe {
            let waited = libc::waitpid(*pid, std::ptr::null_mut(), libc::WNOHANG);
            if waited != 0 {
                return waited < 0
                    && io::Error::last_os_error().kind() == io::ErrorKind::Interrupted;
            }
            // Closing the Bridge endpoint also stops a worker blocked during startup.
            if exiting || closed(stream.as_raw_fd()) {
                libc::kill(*pid, libc::SIGKILL);
            }
            true
        });
        if exiting {
            if children.is_empty() {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(10));
            continue;
        }
        if poll[0].revents & libc::POLLIN == 0 {
            continue;
        }
        let (stream, _) = listener.accept()?;
        if children.len() >= 8
            || !peer(&stream).is_ok_and(|c| c.pid == parent && c.uid == ids.uid && c.gid == ids.gid)
        {
            continue;
        }
        // This single-threaded launcher has no runtime, key or connection to the relay.
        // Without CLONE_VM, Linux copies the stack. Both supported architectures use flags first.
        let Ok(scratch) = Scratch::new(ids) else {
            continue;
        };
        let pid = unsafe {
            libc::syscall(
                libc::SYS_clone,
                libc::CLONE_NEWPID | libc::CLONE_NEWNS | libc::CLONE_NEWIPC | libc::SIGCHLD,
                0,
                0,
                0,
                0,
            ) as i32
        };
        if pid == 0 {
            drop(owner);
            drop(listener);
            drop(children);
            let home = scratch.home();
            drop(scratch);
            let _ = launch(stream, alive, ids, &home);
            unsafe { libc::_exit(1) }
        }
        if pid > 0 {
            children.push((pid, stream, scratch));
        }
    }
}

fn closed(fd: i32) -> bool {
    let mut p = libc::pollfd {
        fd,
        events: libc::POLLRDHUP | libc::POLLHUP,
        revents: 0,
    };
    unsafe { libc::poll(&mut p, 1, 0) != 0 }
}

fn launch(mut stream: UnixStream, alive: File, ids: Accounts, home: &str) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    let mut len = [0; 2];
    stream.read_exact(&mut len)?;
    let mut data = [0; 4096];
    let buf = data
        .get_mut(..u16::from_be_bytes(len) as usize)
        .ok_or_else(|| io::Error::other(UNSAFE))?;
    stream.read_exact(buf)?;
    let grant: Option<Grant> = serde_json::from_slice(buf)?;
    if accounts::check(false)? != Some(ids) {
        return Err(io::Error::other(UNSAFE));
    }
    sandbox::enter(ids, grant.as_ref(), home)?;
    // Credential changes clear PDEATHSIG. Check the original launcher after restoring it.
    unsafe {
        check(libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL))?;
    }
    let mut p = libc::pollfd {
        fd: alive.as_raw_fd(),
        events: libc::POLLIN,
        revents: 0,
    };
    if unsafe { libc::poll(&mut p, 1, 0) } != 0 {
        return Err(io::Error::other(UNSAFE));
    }
    drop(alive);
    stream.set_read_timeout(None)?;
    // Only the unprivileged worker can report a relative checkout path.
    if let Some(g) = &grant {
        if let Err(error) = sandbox::inspect(std::path::Path::new(&g.path)) {
            let message = error.to_string();
            stream.write_all(&(message.len() as u16).to_be_bytes())?;
            return stream.write_all(message.as_bytes());
        }
    }
    stream.write_all(&0u16.to_be_bytes())?;
    worker::run(stream, grant)
}
