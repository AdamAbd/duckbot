"""Manual test on a disposable Linux host. Run as root with the binary and fake relay paths."""
import hashlib
import json
import os
import pathlib
import pty
import pwd
import select
import signal
import shutil
import socket
import stat
import subprocess as sp
import sys
import tempfile
import time
import urllib.error
import urllib.request

binary, fake = sys.argv[1:]
# A private mount keeps installed programs and the test fixtures separate.
if os.getuid() == 0 and os.environ.get("DUCKBOT_PRIVATE_TEST") != "1":
    os.environ["DUCKBOT_PRIVATE_TEST"] = "1"
    os.execvp("unshare", ["unshare", "-m", "--propagation", "private",
                         sys.executable, __file__, binary, fake])
if os.getuid() == 0:
    assert os.readlink("/proc/self/ns/mnt") != os.readlink("/proc/1/ns/mnt")
    sp.run(["mount", "-t", "tmpfs", "-o", "mode=755", "tmpfs", "/usr/local/bin"], check=True)
    shutil.copy(binary, "/usr/local/bin/duckbot")
    if any(os.path.lexists("/usr/bin/" + v) for v in ["claude", "codex", "agy", "opencode"]):
        sys.exit("Use a host without vendor programs in /usr/bin.")

root = pathlib.Path("/var/lib/duckbot")
owner = pathlib.Path("/var/lib/duckbot-accounts")
accounts = ["duckbot-bridge", "duckbot-run", "db527one", "db527two"]
if (not __debug__ or os.getuid() != 0 or os.path.lexists(root) or os.path.lexists(owner)
        or set(accounts).intersection(a.pw_name for a in pwd.getpwall())):
    sys.exit("Use root on a disposable Linux host without Duck Bot.")
runtime = None
logs = []
children = []


def cli(action, expected, *args):
    result = sp.run([binary, action, *args], capture_output=True, timeout=10)
    logs.append(result.stdout + result.stderr)
    assert result.returncode == expected, (action, expected, result.returncode)
    return result.stdout


def request(route, body=None):
    data = None if body is None else json.dumps(body).encode()
    with urllib.request.urlopen(origin + "/fake/" + route, data, timeout=4) as reply:
        return json.load(reply)


def start():
    master, slave = pty.openpty()
    child = sp.Popen([binary, "pair"], stdin=slave, stdout=slave, stderr=sp.PIPE)
    children.append(child)
    os.close(slave)
    os.write(master, (origin + "\n").encode())
    return child, master


def wait_for(check):
    for _ in range(100):
        if check():
            return
        time.sleep(0.1)
    raise AssertionError("timeout")


def finish(child, master):
    child.wait(timeout=8)
    logs.append(child.stderr.read())
    os.close(master)


def protected_runs(project, other, pair, scope, run):
    def command(name, **payload):
        return request("command", {"name": name, "payload": payload})

    def start_run(folder, run_id, prompt="private-prompt", auth="api_key", key="ANTHROPIC_API_KEY"):
        return command("session.start", runId=run_id, agent="claude-code", projectDir=str(folder),
                       prompt=prompt, mode="interactive", auth=auth,
                       secretEnv={key: "fake-vault-value"} if key else {},
                       budget={"maxSeconds": 60}, branch="duckbot/" + run_id)

    def event(name, run_id):
        def matching():
            return [e["payload"] for e in request("events")
                    if e.get("name") == name and e["payload"].get("runId") == run_id]
        wait_for(matching)
        return matching()[0]

    def decide(run_id, decision="allow"):
        perm = event("session.permission", run_id)
        assert perm["command"] == "echo ok"
        assert command("session.input", runId=run_id, type="permission",
                       requestId=perm["requestId"], decision=decision)["ok"]

    vendor = pathlib.Path("/usr/local/bin/claude")
    if os.path.lexists(vendor):
        raise AssertionError("Use a host without Claude Code")
    with vendor.open("xb") as f:
        f.write(pathlib.Path(__file__).with_name("server_agent.py").read_bytes())
    try:
        vendor.chmod(0o755)
        assert any(a["agent"] == "claude-code" and a["authMethods"] == ["api_key"]
                   for a in command("agents.detect")["payload"]["agents"])
        for checkout, sibling in [(project, other), (other, project)]:
            os.chown(checkout, run.pw_uid, run.pw_gid)
            checkout.chmod(0o700)
            def git(*args):
                sp.run(["git", *args], cwd=checkout, user=run.pw_uid, group=run.pw_gid,
                       extra_groups=[], env={"PATH": "/usr/bin"}, check=True, capture_output=True)
            git("init", "-b", "main")
            git("config", "user.email", "test@example.invalid")
            git("config", "user.name", "Test")
            proc = pathlib.Path("/proc") / str(pair.pid)
            info = dict(bridge=pair.pid, uid=run.pw_uid, bus=f"/run/user/{root.stat().st_uid}/bus",
                        hidden=[str(p) for p in [sibling / "probe.json", root / "device-key",
                            root / "device-key.bak", scope / "bridge-folders.json",
                            proc / "environ", proc / "mem", proc / "fd/0", "/etc/shadow"]])
            (checkout / "probe.json").write_text(json.dumps(info))
            (checkout / "probe.json").chmod(0o644)
            git("add", ".")
            git("commit", "-m", "fixture")
        cli("folders", 0, "add", str(other))
        assert start_run(project.parent, "run_out")["error"]["code"] == "folder_not_allowed"
        (project / "escape").symlink_to(other.parent)
        assert start_run(project / "escape", "run_sym")["error"]["code"] == "folder_not_allowed"
        (project / "escape").unlink()
        os.link(other / "probe.json", project / "link")
        assert not start_run(project, "run_link")["ok"]
        (project / "link").unlink()
        saved = project.with_suffix(".saved")
        project.rename(saved)
        try:
            project.mkdir()
            os.chown(project, run.pw_uid, run.pw_gid)
            assert start_run(project, "run_replace")["error"]["code"] == "folder_not_allowed"
        finally:
            project.rmdir()
            saved.rename(project)
        assert not command("folders.request", path=str(project.parent))["ok"]
        sp.run(["gpasswd", "-a", accounts[2], accounts[1]], check=True, capture_output=True)
        try:
            assert not start_run(project, "run_group")["ok"]
        finally:
            sp.run(["gpasswd", "-d", accounts[2], accounts[1]], check=True, capture_output=True)
        vendor.chmod(0o777)
        assert not start_run(project, "run_unsafe")["ok"]
        vendor.chmod(0o755)
        root.chmod(0o755)
        try:
            assert not start_run(project, "run_dir")["ok"]
        finally:
            root.chmod(0o700)
        assert start_run(project, "run_login", auth="local_login", key=None)["error"]["code"] == "auth_not_allowed"
        assert start_run(project, "run_env", key="UNEXPECTED")["error"]["code"] == "auth_not_allowed"
        first = start_run(project, "run_first")
        assert first["ok"], first.get("error", {}).get("code")
        second = start_run(other, "run_second", "private-prompt linger")
        assert second["ok"]
        event("session.permission", "run_first")
        cli("folders", 1, "remove", str(project))
        assert not command("folders.remove", path=str(project))["ok"]
        # Changing the original path after start cannot redirect this Run to another checkout.
        project.rename(saved)
        project.symlink_to(other, target_is_directory=True)
        try:
            decide("run_first")
            assert event("session.done", "run_first")["status"] == "succeeded"
        finally:
            project.unlink()
            saved.rename(project)
        decide("run_second")
        assert sp.check_output(["git", "-c", f"safe.directory={project}", "-C", project,
                                "show", "duckbot/run_first:completed"]) == b"ok"
        pulse = pathlib.Path(second["payload"]["worktree"]) / "pulse"
        wait_for(pulse.exists)
        assert command("session.cancel", runId="run_second", reason="user")["ok"]
        assert event("session.done", "run_second")["status"] == "cancelled"
        stamp = pulse.stat().st_mtime_ns
        time.sleep(0.3)
        assert pulse.stat().st_mtime_ns == stamp
        assert "fake-vault-value" not in json.dumps(request("events"))
        assert start_run(project, "run_denied", "private-prompt deny")["ok"]
        decide("run_denied", "deny")
        assert event("session.done", "run_denied")["status"] == "succeeded"
        assert sp.run(["git", "-c", f"safe.directory={project}", "-C", project,
                       "cat-file", "-e", "duckbot/run_denied:completed"], capture_output=True).returncode != 0
        third = start_run(other, "run_lost", "private-prompt linger")
        assert third["ok"]
        decide("run_lost")
        pulse = pathlib.Path(third["payload"]["worktree"]) / "pulse"
        wait_for(pulse.exists)
        launcher, = pathlib.Path(f"/proc/{pair.pid}/task/{pair.pid}/children").read_text().split()
        os.kill(int(launcher), signal.SIGKILL)
        assert event("session.done", "run_lost")["status"] == "failed"
        stamp = pulse.stat().st_mtime_ns
        time.sleep(0.3)
        assert pulse.stat().st_mtime_ns == stamp
        error = start_run(project, "run_no_launcher")["error"]
        assert error["code"] == "internal" and "protection unavailable" in error["message"]
        cli("folders", 0, "remove", str(other))
        print("PASS isolated concurrent Runs, Approval, Stop, branch and hostile probes")
    finally:
        vendor.unlink()


try:
    for account in accounts[2:]:
        sp.run(["useradd", "-M", account], check=True)
    relay = sp.Popen([fake], stdout=sp.PIPE, text=True)
    children.append(relay)
    origin = relay.stdout.readline().strip()
    assert origin.startswith("http://127.0.0.1:")
    # Reproduce a power loss after each privileged create. Never adopt an existing account.
    for step in range(3):
        if step < 2:
            home = str(root) if step == 0 else "/nonexistent"
            sp.run(["useradd", "--system", "--user-group", "--home-dir", home, "--no-create-home",
                    "--shell", "/usr/sbin/nologin", accounts[step]], check=True)
        else:
            ids = [str(i) for name in accounts[:2] for i in pwd.getpwnam(name)[2:4]]
            owner.write_text(":".join(ids))
            owner.chmod(0o600)
        pair, tty = start()
        finish(pair, tty)
        assert pair.returncode == 1 and b"incomplete" in logs[-1] and b"bridge.md#linux-server" in logs[-1]
        assert not root.exists() and owner.exists() == (step == 2)
        assert (accounts[1] in [a.pw_name for a in pwd.getpwall()]) == (step > 0)
    owner.unlink()
    for name in accounts[:2]:
        sp.run(["userdel", name], check=True)
    print("PASS setup stopped after each of the three steps")
    assert b"Offline" in cli("status", 2)
    os.umask(0)
    pair, tty = start()
    wait_for(lambda: request("state")["pairings"])
    code = request("state")["pairings"][0]["code"]
    assert select.select([tty], [], [], 3)[0]
    display = os.read(tty, 4096)
    formatted = code[:4] + "-" + code[4:]
    assert formatted.encode() in display
    assert code.encode() not in pathlib.Path(f"/proc/{pair.pid}/cmdline").read_bytes()
    key = root / "device-key"
    seed = key.read_bytes()
    assert len(seed) == 44
    assert stat.S_IMODE(root.stat().st_mode) == 0o700
    assert stat.S_IMODE(key.stat().st_mode) == 0o600
    assert root.owner() == key.owner() == "duckbot-bridge"
    assert not list(root.rglob("*~"))
    assert [p for p in root.rglob("*") if p.is_file() and seed in p.read_bytes()] == [key]
    # Even an accidentally readable backup stays inside the private directory.
    backup = root / "device-key.bak"
    backup.write_bytes(b"synthetic-backup")
    backup.chmod(0o644)
    for account in accounts[1:]:
        for target in [root, key, root / "device-key.bak"]:
            assert sp.run(["runuser", "-u", account, "--", "test", "-r", target]).returncode == 1
        result = sp.run(["runuser", "-u", account, "--", binary, "unpair"], capture_output=True)
        assert result.returncode == 1 and b"administrator" in result.stderr

    request("confirm", {"code": code})
    try:
        request("confirm", {"code": code})
        raise AssertionError("code accepted twice")
    except urllib.error.HTTPError as error:
        assert error.code == 400
    wait_for(lambda: request("state")["connected"])
    hello = request("state")["hello"]
    assert hello["platform"] == "linux" and hello["name"] == socket.gethostname()
    assert hello["v"] == 2 and not any(hello["capabilities"].values())
    time.sleep(0.3)
    assert b"Online" in cli("status", 0)
    scope = root / hashlib.sha256(origin.encode()).hexdigest()
    saved = (scope / "bridge.json").read_bytes()
    identity = (key.stat().st_uid, key.stat().st_gid)
    assert request("command", {"name": "projects.list"})["payload"]["folders"] == []
    assert not request("command", {"name": "session.start", "payload": {
        "prompt": "private-prompt", "output": "private-output"}})["ok"]
    update = request("command", {"name": "agents.update", "payload": {"agent": "codex"}})
    assert not update["ok"] and update["error"]["code"] == "folder_not_allowed"
    with tempfile.TemporaryDirectory(prefix="duckbot test ") as directory:
        project = pathlib.Path(directory)
        for invalid in ["relative", "/", "/root", str(root), directory]:
            cli("folders", 1, "add", invalid)
        run = pwd.getpwnam("duckbot-run")
        os.chown(project, run.pw_uid, run.pw_gid)
        project.chmod(0o700)
        alias = project / "alias"
        alias.symlink_to(project)
        cli("folders", 1, "add", str(alias))
        alias.unlink()
        cli("folders", 0, "add", directory)
        assert directory.encode() in cli("folders", 0, "list")
        wait_for(lambda: any(e.get("name") == "folders.changed" and e["payload"]["folders"]
                             for e in request("events")))
        listing = request("command", {"name": "projects.list"})["payload"]
        assert [f["path"] for f in listing["folders"]] == [directory]
        assert not listing["canRequest"]
        with tempfile.TemporaryDirectory() as other:
            protected_runs(project, pathlib.Path(other), pair, scope, run)
        cli("folders", 0, "remove", directory)
        assert request("command", {"name": "projects.list"})["payload"]["folders"] == []
        print("PASS folder commands and live relay list")
    backup.unlink()
    request("revoke", {})
    finish(pair, tty)
    assert not key.exists()
    cli("status", 2)
    # Restore the previous local state to test revocation at the relay.
    scope.mkdir(exist_ok=True, mode=0o700)
    os.chown(scope, *identity)
    for path, data in [(key, seed), (root / "origin", origin.encode()), (scope / "bridge.json", saved)]:
        path.touch(mode=0o600)
        path.write_bytes(data)
        os.chown(path, *identity)
    pair, tty = start()
    finish(pair, tty)
    assert not key.exists() and request("state")["authOk"] == 1
    pair, tty = start()
    wait_for(lambda: key.exists() and key.stat().st_size == 44)
    assert key.read_bytes() != seed
    relay.terminate()
    relay.wait()
    scope.mkdir(exist_ok=True, mode=0o700)
    os.chown(scope, *identity)
    folders = scope / "bridge-folders.json"
    folders.write_text("[]")
    cli("unpair", 0)
    finish(pair, tty)
    assert not key.exists() and not folders.exists()
    if shutil.which("gnome-keyring-daemon"):
        # Supply a private Secret Service to this disposable account.
        session = pathlib.Path("/run/user") / str(identity[0])
        session.mkdir(mode=0o700)
        runtime = session
        os.chown(session, *identity)
        env = {"HOME": str(root), "USER": accounts[0], "XDG_RUNTIME_DIR": str(session),
               "DBUS_SESSION_BUS_ADDRESS": "unix:path=" + str(session / "bus")}
        def service(*args, **options):
            child = sp.Popen(args, user=identity[0], group=identity[1], extra_groups=[],
                             cwd=root, env=env, stdout=sp.DEVNULL, stderr=sp.DEVNULL, **options)
            children.append(child)
            return child
        # A session bus alone does not supply a keyring.
        config = session / "bus.conf"
        config.write_text('<busconfig><type>session</type><listen>unix:tmpdir=/tmp</listen><policy context="default">'
                          '<allow send_destination="*"/><allow receive_sender="*"/>'
                          '<allow own="*"/></policy></busconfig>')
        config.chmod(0o644)
        service("/usr/bin/dbus-daemon", "--config-file=" + str(config), "--nofork", "--address=" + env["DBUS_SESSION_BUS_ADDRESS"])
        wait_for(lambda: (session / "bus").exists())
        relay = sp.Popen([fake], stdout=sp.PIPE, text=True)
        children.append(relay)
        origin = relay.stdout.readline().strip()
        pair, tty = start()
        wait_for(lambda: pair.poll() is not None or request("state")["pairings"])
        assert key.exists() and not (root / "keyring").exists(), "No Secret Service on this bus"
        cli("unpair", 0)
        finish(pair, tty)
        relay.terminate()
        relay.wait()
        daemon = service("/usr/bin/gnome-keyring-daemon", "--foreground", "--unlock", "--components=secrets", stdin=sp.PIPE)
        daemon.stdin.write(os.urandom(12).hex().encode())
        daemon.stdin.close()
        time.sleep(0.6)
        assert daemon.poll() is None, "Secret Service stopped"
        probe = service("/usr/bin/gdbus", "introspect", "--session", "--dest", "org.freedesktop.secrets",
                        "--object-path", "/org/freedesktop/secrets")
        assert probe.wait(timeout=5) == 0, "Secret Service not ready"
        relay = sp.Popen([fake], stdout=sp.PIPE, text=True)
        children.append(relay)
        origin = relay.stdout.readline().strip()
        pair, tty = start()
        wait_for(lambda: pair.poll() is not None or request("state")["pairings"])
        if pair.poll() is not None:
            raise AssertionError("Pair stopped during key storage" if (root / "keyring").exists() else "Setup failed")
        assert (root / "keyring").exists() and not key.exists()
        request("confirm", {"code": request("state")["pairings"][0]["code"]})
        wait_for(lambda: request("state")["connected"])
        pair.kill()
        finish(pair, tty)
        pair, tty = start()
        wait_for(lambda: request("state")["authOk"] == 2)
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as other:
            project = pathlib.Path(directory)
            os.chown(project, run.pw_uid, run.pw_gid)
            project.chmod(0o700)
            cli("folders", 0, "add", directory)
            protected_runs(project, pathlib.Path(other), pair, root / hashlib.sha256(origin.encode()).hexdigest(), run)
        cli("unpair", 0)
        finish(pair, tty)
        assert not (root / "keyring").exists()
        print("PASS Secret Service, restart and Unpair")
    for value in [seed, code.encode(), formatted.encode(), b"private-prompt", b"private-output", b"fake-vault-value"]:
        assert value not in b"".join(logs)
    print("PASS Linux Pairing, account isolation, status, revoke, offline Unpair and logs")
finally:
    for child in reversed(children):
        if child.poll() is None:
            child.kill()
            child.wait()
    for account in accounts:
        if account in [a.pw_name for a in pwd.getpwall()]:
            sp.run(["userdel", account], check=True)
    if runtime:
        shutil.rmtree(runtime)
    owner.unlink(missing_ok=True)
    if root.exists():
        shutil.rmtree(root)
    assert not set(accounts).intersection(a.pw_name for a in pwd.getpwall())
    assert not root.exists() and not owner.exists() and not (runtime and runtime.exists())
    print("PASS test accounts and data removed")
