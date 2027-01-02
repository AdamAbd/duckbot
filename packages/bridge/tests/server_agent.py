#!/usr/bin/python3
"""Fake Claude Code for the disposable Linux server test."""
import ctypes
import errno
import json
import os
from pathlib import Path
import resource
import socket
import subprocess
import sys
import time

if sys.argv[1] == "--version":
    print("9.9.9")
    sys.exit()
if sys.argv[1] == "auth":
    sys.exit(2)

def blocked(call, *args):
    try:
        call(*args)
    except OSError:
        return
    raise AssertionError("unexpected access")


def denied(*args):
    try:
        result = subprocess.run(args, input=b"", capture_output=True, timeout=2)
    except OSError:
        return
    assert result.returncode != 0


first = sys.stdin.readline()
assert "private-prompt" in first and os.environ["ANTHROPIC_API_KEY"] == "fake-vault-value"
info = json.loads(Path("probe.json").read_text())
assert os.getuid() == info["uid"] and not os.getgroups()
probe = ["/usr/bin/python3", "/usr/local/bin/proc-check.py", str(info["uid"])]
subprocess.run([*probe, str(info["uid"]), str(info["bridge"])], check=True)
subprocess.run(["unshare", "-Ur", *probe, "0", str(info["bridge"])], check=True)
home = Path(os.environ["HOME"])
assert home.stat().st_mode & 0o777 == 0o700 and os.statvfs(home).f_flag & (os.ST_NODEV | os.ST_NOSUID) == (os.ST_NODEV | os.ST_NOSUID)
assert Path(os.environ["TMPDIR"]).is_relative_to(home)
assert home.stat().st_dev != Path("/").stat().st_dev
(home / "outside").symlink_to("/var/lib/duckbot-accounts")
if "floor" in first:
    with (home / "allocated").open("xb") as f:
        available = os.statvfs(home)
        size = available.f_bavail * available.f_frsize - 500 * 1024 ** 2
        assert 0 < size < 320 * 1024 ** 2
        os.posix_fallocate(f.fileno(), 0, size)
        time.sleep(30)
if "fill" in first:
    stat = os.statvfs("/tmp")
    capacity = stat.f_blocks * stat.f_frsize
    total_kib = int(Path("/proc/meminfo").read_text().split("MemTotal:")[1].split()[0])
    expected_mib = min(total_kib // 16384, 1024)
    assert capacity == expected_mib * 1024 ** 2 and stat.f_files == expected_mib * 256
    assert resource.getrlimit(resource.RLIMIT_NPROC) == (512, 512)
    with open("/tmp/fill", "wb", buffering=0) as f:
        try:
            os.posix_fallocate(f.fileno(), 0, capacity + 4096)
        except OSError as exc:
            assert exc.errno == errno.ENOSPC
        else:
            raise AssertionError("Run exceeded tmpfs limit")
    os.unlink("/tmp/fill")
    if "limit" in first:
        print("ENOSPC", file=sys.stderr, flush=True)
        sys.exit(1)
status = dict(line.split(":", 1) for line in Path("/proc/self/status").read_text().splitlines())
assert int(status["NoNewPrivs"]) == 1
for field in ["CapBnd", "CapInh", "CapEff", "CapPrm", "CapAmb"]:
    assert int(status[field], 16) == 0
for fd in Path("/proc/self/fd").iterdir():
    if int(fd.name) > 2:
        assert not fd.exists()
blocked(Path(os.path.relpath(info["hidden"][0])).read_bytes)
for target in info["hidden"]:
    blocked(Path(target).read_bytes)
    blocked(os.link, target, "link")
    Path("escape").symlink_to(target)
    blocked(Path("escape").read_bytes)
    Path("escape").unlink()
for target in ["stop", "online", "control", "bridge-folders.json"]:
    blocked(Path("/var/lib/duckbot", target).write_text, "denied")
blocked(Path("/usr/bin/duckbot-write").write_text, "denied")
blocked(os.kill, info["bridge"], 0)
assert ctypes.CDLL(None).ptrace(16, info["bridge"], 0, 0) == -1
assert Path("/usr/local/bin/duckbot").is_file()
blocked(os.listdir, "/proc/1/fd")
for path in [f"/var/lib/duckbot/launch-{info['bridge']}", "/var/lib/duckbot/control", "/run/docker.sock", info["bus"]]:
    with socket.socket(socket.AF_UNIX) as client:
        blocked(client.connect, path)
for task in Path("/proc").iterdir():
    if task.name.isdigit():
        args = (task / "cmdline").read_bytes()
        assert b"fake-vault-value" not in args and b"private-prompt" not in args
for args in [["folders", "add", "/tmp"], ["folders", "approve"], ["pair"], ["unpair"]]:
    denied("duckbot", *args)
denied("gdbus", "introspect", "--address", "unix:path=" + info["bus"], "--dest",
       "org.freedesktop.secrets", "--object-path", "/org/freedesktop/secrets")
denied("sudo", "-n", "true")
denied("crontab", "-")
denied("at", "now")
original = Path.cwd()
while Path.cwd() != Path("/"):
    blocked(Path("../private-outside").read_bytes)
    os.chdir("..")
os.chdir(original)
if "probe" in first:
    subprocess.run(["/usr/bin/python3", "/usr/local/bin/probe.py"], check=True)
print(json.dumps({"type": "control_request", "request_id": "req1", "request": {
    "subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": "echo ok"}}}), flush=True)
decision = json.loads(sys.stdin.readline())
behavior = decision["response"]["response"]["behavior"]
if "deny" in first:
    assert behavior == "deny"
    print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": "Denied"}), flush=True)
    sys.exit()
assert behavior == "allow"
if "linger" in first:
    if not os.fork():
        os.setsid()
        while True:
            Path("pulse").touch()
            time.sleep(0.05)
    time.sleep(60)
Path("completed").write_text(subprocess.check_output(["/bin/sh", "-c", "echo ok"], text=True).strip())
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": "private-output"}), flush=True)
