"""Manual test on a disposable Linux host. Run as root with the binary and fake relay paths."""
import hashlib
import json
import os
import pathlib
import pty
import pwd
import select
import shutil
import socket
import stat
import subprocess as sp
import sys
import time
import urllib.error
import urllib.request

binary, fake = sys.argv[1:]
root = pathlib.Path("/var/lib/duckbot")
owner = pathlib.Path("/var/lib/duckbot-accounts")
accounts = ["duckbot-bridge", "duckbot-run", "db527one", "db527two"]
if (not __debug__ or os.getuid() != 0 or os.path.lexists(root) or os.path.lexists(owner)
        or set(accounts).intersection(a.pw_name for a in pwd.getpwall())):
    sys.exit("Use root on a disposable Linux host without Duck Bot.")
runtime = None
logs = []
children = []


def cli(action, expected):
    result = sp.run([binary, action], capture_output=True, timeout=10)
    logs.append(result.stdout + result.stderr)
    assert result.returncode == expected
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
    backup.unlink()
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
        cli("unpair", 0)
        finish(pair, tty)
        assert not (root / "keyring").exists()
        print("PASS Secret Service, restart and Unpair")
    for value in [seed, code.encode(), formatted.encode(), b"private-prompt", b"private-output"]:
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
