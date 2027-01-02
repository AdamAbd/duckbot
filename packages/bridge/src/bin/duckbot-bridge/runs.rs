//! The key owner handles grants and relay frames. No Git or vendor program runs here.
use super::{
    launcher::{Grant, Launcher, UNSAFE},
    sandbox, storage,
    worker::Reply,
};
use duckbot_bridge::{
    folders::FolderError,
    protocol::{
        events, expect_empty_object, BridgeError, ErrorCode, RelayCommand, SessionCancel,
        SessionInput, SessionStart, MAX_ACTIVE_RUNS,
    },
    relay::CommandHandler,
    service::Bridge,
};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    io,
    os::unix::fs::MetadataExt,
    path::Path,
    sync::{Arc, Mutex, OnceLock, Weak},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::UnixStream,
    sync::{mpsc, oneshot},
};

type Result = std::result::Result<Value, BridgeError>;
type Request = (Value, oneshot::Sender<Result>);
struct Active {
    project: String,
    input: mpsc::Sender<Request>,
    stop: Option<oneshot::Sender<()>>,
}
pub struct Runs {
    pub bridge: OnceLock<Weak<Bridge>>,
    launcher: Arc<Launcher>,
    uid: u32,
    origin: String,
    active: Mutex<HashMap<String, Active>>,
}

fn unsafe_run<T>(_: T) -> BridgeError {
    BridgeError::new(ErrorCode::Internal, UNSAFE)
}
fn denied<T>(_: T) -> BridgeError {
    BridgeError::new(ErrorCode::FolderNotAllowed, "Folder not allowed.")
}
fn missing<T>(_: T) -> BridgeError {
    BridgeError::new(ErrorCode::SessionNotFound, "No active Run.")
}
async fn write(writer: &mut tokio::net::unix::OwnedWriteHalf, value: Value) -> io::Result<()> {
    let mut data = serde_json::to_vec(&value)?;
    data.push(b'\n');
    writer.write_all(&data).await
}

impl Runs {
    pub fn new(origin: String, uid: u32, launcher: Launcher) -> Arc<Self> {
        Arc::new(Self {
            origin,
            uid,
            launcher: Arc::new(launcher),
            active: Mutex::default(),
            bridge: OnceLock::new(),
        })
    }
    fn bridge(&self) -> Arc<Bridge> {
        self.bridge.get().unwrap().upgrade().unwrap()
    }

    pub fn remove(&self, path: &str) -> std::result::Result<(), FolderError> {
        let active = self.active.lock().unwrap();
        let bridge = self.bridge();
        let folder = bridge
            .folders
            .list()
            .into_iter()
            .find(|f| f.path == path)
            .ok_or(FolderError::NotFound)?;
        if active
            .values()
            .any(|r| Path::new(&r.project).starts_with(path))
        {
            return Err(FolderError::InUse);
        }
        bridge.folder_removed(&folder.id)?;
        Ok(())
    }

    pub async fn add(&self, path: &str) -> std::result::Result<(), String> {
        let p = Path::new(path);
        if !sandbox::valid(p)
            || p.canonicalize()
                .map_or(true, |real| real.as_os_str() != p.as_os_str())
            || std::fs::read_to_string("/etc/passwd")
                .map_err(|_| UNSAFE)?
                .lines()
                .any(|l| l.split(':').nth(5) == Some(path))
        {
            return Err("Use an absolute, real project folder outside system folders. Do not allow a whole home folder.".into());
        }
        let m = p.metadata().map_err(|_| UNSAFE)?;
        if !m.is_dir() || m.uid() != self.uid || m.mode() & 0o700 != 0o700 {
            return Err("duckbot-run needs its own writable checkout. Use a new path only.\nsudo install -d -o duckbot-run -g duckbot-run -m 0700 /srv/duckbot-project\nsudo -u duckbot-run git clone --no-local URL /srv/duckbot-project".into());
        }
        let grant = Grant {
            path: path.into(),
            identity: (m.dev(), m.ino()),
        };
        self.open(Some(grant.clone()), 60)
            .await
            .map_err(|e| e.message)?;
        let bridge = self.bridge();
        bridge
            .folders
            .add_pinned(p, grant.identity)
            .map_err(|e| e.to_string())?;
        bridge.send_event(events::FOLDERS_CHANGED, bridge.projects_payload());
        Ok(())
    }

    fn reserve(
        &self,
        id: &str,
        project: &str,
        active: Active,
    ) -> std::result::Result<Grant, BridgeError> {
        let mut map = self.active.lock().unwrap();
        let bridge = self.bridge();
        let path = bridge.folders.resolve(project).map_err(denied)?;
        if path.as_os_str() != Path::new(project).as_os_str() {
            return Err(denied(()));
        }
        let root = bridge
            .folders
            .list()
            .into_iter()
            .filter(|f| path.starts_with(&f.path))
            .max_by_key(|f| f.path.len())
            .ok_or_else(|| denied(()))?;
        let meta = std::fs::metadata(&root.path).map_err(denied)?;
        let identity = (meta.dev(), meta.ino());
        if root.identity != Some(identity) {
            return Err(denied(()));
        }
        if map.len() >= MAX_ACTIVE_RUNS || map.contains_key(id) {
            return Err(BridgeError::new(
                ErrorCode::SessionBusy,
                "Run limit reached or duplicate Run.",
            ));
        }
        map.insert(id.into(), active);
        Ok(Grant {
            path: root.path,
            identity,
        })
    }

    async fn open(
        &self,
        grant: Option<Grant>,
        seconds: u64,
    ) -> std::result::Result<UnixStream, BridgeError> {
        let launcher = self.launcher.clone();
        let inspect = grant.is_some();
        let stream = tokio::task::spawn_blocking(move || launcher.connect(grant.as_ref()))
            .await
            .map_err(unsafe_run)?
            .map_err(unsafe_run)?;
        stream.set_nonblocking(true).map_err(unsafe_run)?;
        let mut stream = UnixStream::from_std(stream).map_err(unsafe_run)?;
        if inspect {
            // Dropping this future on Stop also closes the launcher's monitor socket.
            let len =
                tokio::time::timeout(std::time::Duration::from_secs(seconds), stream.read_u16())
                    .await
                    .map_err(|_| {
                        BridgeError::new(
                            ErrorCode::Internal,
                            "The folder is too large to check in time. Choose a smaller checkout.",
                        )
                    })?
                    .map_err(unsafe_run)? as usize;
            if len > 0 {
                if len > 1024 {
                    return Err(unsafe_run(()));
                }
                let mut bytes = vec![0; len];
                stream.read_exact(&mut bytes).await.map_err(unsafe_run)?;
                return Err(BridgeError::new(
                    ErrorCode::FolderNotAllowed,
                    String::from_utf8_lossy(&bytes),
                ));
            }
        }
        Ok(stream)
    }

    async fn session(self: Arc<Self>, payload: Value) -> Result {
        let start = SessionStart::parse(payload.clone())?;
        let low = || BridgeError::new(ErrorCode::Internal, storage::FULL);
        if !storage::space() {
            return Err(low());
        }
        let (input, mut requests) = mpsc::channel::<Request>(16);
        let (stop, mut stopped) = oneshot::channel();
        let id = start.run_id;
        let grant = self.reserve(
            &id,
            &start.project_dir,
            Active {
                project: start.project_dir.clone(),
                input,
                stop: Some(stop),
            },
        )?;
        let (response, rx) = oneshot::channel();
        tokio::spawn(async move {
            let mut replies = VecDeque::from([response]);
            let mut seq = 0;
            let mut started = false;
            let mut done = None;
            let mut completion = None;
            let work = async {
                // Leave time for Git and the agent inside the 15-second relay deadline.
                let stream = match self.open(Some(grant), 12).await {
                    Ok(stream) => stream.into_std()?,
                    Err(error) => {
                        if let Some(reply) = replies.pop_front() {
                            let _ = reply.send(Err(error));
                        }
                        return Ok(());
                    }
                };
                completion = Some(UnixStream::from_std(stream.try_clone()?)?);
                let stream = UnixStream::from_std(stream)?;
                let (reader, mut writer) = stream.into_split();
                let mut lines = BufReader::new(reader).lines();
                write(&mut writer, json!([self.origin, payload])).await?;
                loop {
                    tokio::select! {
                        Some((input, reply)) = requests.recv() => {
                            replies.push_back(reply);
                            write(&mut writer, input).await?;
                        }
                        line = lines.next_line() => {
                            let Some(line) = line? else { break };
                            match serde_json::from_str::<Reply>(&line)? {
                                Reply::Result(result) => {
                                    let failed = !started && result.is_err();
                                    started |= result.is_ok();
                                    if let Some(tx) = replies.pop_front() {
                                        let _ = tx.send(result);
                                    }
                                    if failed || done.is_some() { break; }
                                }
                                Reply::Event(name, data) => {
                                    if let Some(n) = data["seq"].as_u64() { seq = n; }
                                    match name.as_str() {
                                        events::SESSION_DONE => {
                                            done = Some(data);
                                            if started { break; }
                                        }
                                        events::SESSION_EVENT | events::SESSION_PERMISSION | events::USAGE_SNAPSHOT => {
                                            self.bridge().send_event(&name, data);
                                        }
                                        _ => break,
                                    }
                                }
                            }
                        }
                    }
                }
                Ok::<(), io::Error>(())
            };
            let monitor = async {
                while storage::space() {
                    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                }
            };
            let mut full = false;
            let cancelled = tokio::select! {biased; _=&mut stopped=>true,_=monitor=>{full=true;false},_=work=>false};
            if full {
                if let Some(tx) = replies.pop_front() {
                    let _ = tx.send(Err(low()));
                }
                done = Some(
                    json!({"runId":id,"seq":seq+1,"durationMs":0,"status":"failed","summary":storage::FULL}),
                );
            }
            // The launcher holds its endpoint until waitpid confirms namespace teardown.
            // Keep the reservation until then, even if the agent changed its process group.
            if let Some(mut stream) = completion {
                let _ = stream.shutdown().await;
                let _ = tokio::io::copy(&mut stream, &mut tokio::io::sink()).await;
            }
            self.active.lock().unwrap().remove(&id);
            if started {
                let status = if cancelled { "cancelled" } else { "failed" };
                let payload = done.unwrap_or_else(|| {
                    json!({
                        "runId": id, "seq": seq + 1, "durationMs": 0, "status": status
                    })
                });
                self.bridge().send_event(events::SESSION_DONE, payload);
            }
        });
        rx.await.map_err(unsafe_run)?
    }

    async fn dispatch(self: Arc<Self>, command: RelayCommand, payload: Value) -> Result {
        match command {
            RelayCommand::AgentsDetect => {
                expect_empty_object(&payload)?;
                let stream = self.open(None, 5).await?;
                let (reader, mut writer) = stream.into_split();
                write(&mut writer, json!([self.origin, null]))
                    .await
                    .map_err(unsafe_run)?;
                let line = BufReader::new(reader)
                    .lines()
                    .next_line()
                    .await
                    .map_err(unsafe_run)?
                    .ok_or_else(|| unsafe_run(()))?;
                match serde_json::from_str(&line).map_err(unsafe_run)? {
                    Reply::Result(result) => result,
                    _ => Err(unsafe_run(())),
                }
            }
            RelayCommand::SessionStart => self.session(payload).await,
            RelayCommand::SessionInput => {
                let msg = SessionInput::parse(payload.clone())?;
                let (tx, rx) = oneshot::channel();
                self.active
                    .lock()
                    .unwrap()
                    .get(msg.run_id())
                    .ok_or_else(|| missing(()))?
                    .input
                    .try_send((payload, tx))
                    .map_err(missing)?;
                rx.await.map_err(missing)?
            }
            RelayCommand::SessionCancel => {
                let cancel = SessionCancel::parse(payload)?;
                let mut stopped = vec![];
                for (id, run) in self.active.lock().unwrap().iter_mut() {
                    if matches!(&cancel,SessionCancel::One{run_id,..} if run_id!=id) {
                        continue;
                    }
                    if let Some(stop) = run.stop.take() {
                        let _ = stop.send(());
                        stopped.push(id.clone());
                    }
                }
                Ok(json!({"stopped":stopped}))
            }
            RelayCommand::FoldersRemove => {
                let path = payload["path"]
                    .as_str()
                    .filter(|_| payload.as_object().is_some_and(|o| o.len() == 1))
                    .ok_or_else(|| denied(()))?;
                self.remove(path).map_err(|_| {
                    BridgeError::new(ErrorCode::SessionBusy, "Cannot remove folder.")
                })?;
                Ok(self.bridge().projects_payload())
            }
            _ => Err(denied(())),
        }
    }
}
impl CommandHandler for Runs {
    fn active_runs(&self) -> Vec<String> {
        self.active.lock().unwrap().keys().cloned().collect()
    }
    fn handle(
        self: Arc<Self>,
        command: RelayCommand,
        payload: Value,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result> + Send>> {
        Box::pin(self.dispatch(command, payload))
    }
}
