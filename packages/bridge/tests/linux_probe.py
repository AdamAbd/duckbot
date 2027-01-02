"""Optional, account-free smoke checks inside the protected Run. Use only public test endpoints."""
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
import time


def check(*args):
    try:
        result = subprocess.run(args, env={"HOME": "/tmp/home", "PATH": "/usr/local/bin:/usr/bin",
                                          "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"},
                                stdin=subprocess.DEVNULL, capture_output=True, timeout=12)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0


checks = {
    "awk": check("awk", "BEGIN {exit (1+1 != 2)}"),
    "git": check("git", "status", "--short"),
    "node": check("node", "-e", "process.exit(0)"),
    "userns": check("unshare", "-Ur", "true"),
    "bubblewrap": check("bwrap", "--unshare-user", "--ro-bind", "/", "/", "--", "/usr/bin/true"),
    "claude": check("/usr/local/bin/official/bin/claude", "--version"),
}
codex = "/usr/local/bin/official/bin/codex"
checks["codex"] = check(codex, "--version")
sandbox = [codex, "sandbox", "-c", 'sandbox_mode="workspace-write"', "--"]
checks["true"] = check(*sandbox, "/usr/bin/true")
checks["inside"] = check(*sandbox, "/usr/bin/touch", "allowed") and Path("allowed").exists()
outside = Path(os.pardir) / "outside"
# The outer Run can write here. The nested workspace sandbox must reject it.
outside.touch()
outside.unlink()
checks["outside_denied"] = not check(*sandbox, "/usr/bin/touch", str(outside)) and not outside.exists()
srt = "/usr/local/bin/official/bin/srt"
settings = Path("/tmp/home/settings.json")
settings.write_text(json.dumps({"filesystem": {"allowWrite": [str(Path.cwd())], "denyRead": [], "denyWrite": []},
                               "network": {"allowedDomains": [], "deniedDomains": []}}))
runtime = [srt, "--settings", str(settings)]
checks["srt_true"] = check(*runtime, "true")
checks["srt_inside"] = check(*runtime, "touch", "allowed-srt") and Path("allowed-srt").exists()
checks["srt_outside_denied"] = not check(*runtime, "touch", str(outside)) and not outside.exists()
checks["dns"] = checks["tls"] = False
try:
    host = "registry.npmjs.org"
    checks["dns"] = bool(socket.getaddrinfo(host, 443))
    with socket.create_connection((host, 443), timeout=5) as raw:
        with ssl.create_default_context().wrap_socket(raw, server_hostname=host) as conn:
            checks["tls"] = bool(conn.getpeercert())
except OSError:
    pass
# Build a disposable TypeScript project. Do not inherit the fake agent key.
project = Path("sample")
project.mkdir()
(project / ".gitignore").write_text("node_modules/\ndist/\n")
(project / "package.json").write_text(json.dumps({
    "name": "server-check", "private": True,
    "devDependencies": {"typescript": "5.9.3", "@types/node": "22.15.30", "vite": "6.4.1"},
    "dependencies": {"react": "19.1.1", "react-dom": "19.1.1"},
    "scripts": {"build": "tsc --skipLibCheck --outDir lib sum.ts && vite build", "test": "node --test sum.test.cjs"},
}))
(project / "sum.ts").write_text("export const sum = (a:number,b:number) => a+b;")
(project / "sum.test.cjs").write_text("require('node:test')('sum',()=>require('node:assert').equal(require('./lib/sum').sum(2,3),5))")
(project / "index.html").write_text('<div id="root"></div><script type="module" src="/main.js"></script>')
(project / "main.js").write_text("import React from 'react';import {createRoot} from 'react-dom/client';import {sum} from './sum.ts';createRoot(document.body).render(React.createElement('p',null,sum(2,3)))")
peak = [0, 0, 0]
base = os.statvfs("/tmp/home")
for stage in ["install", "build", "test"]:
    args = ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--fetch-retries=0"] if stage == "install" else ["run", stage]
    proc = subprocess.Popen(["node", "/usr/local/lib/node_modules/npm/bin/npm-cli.js", *args],
                            cwd=project, env={"HOME": "/tmp/home", "TMPDIR": os.environ["TMPDIR"], "PATH": "/usr/local/bin:/usr/bin"},
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    while proc.poll() is None:
        fs = os.statvfs("/tmp/home")
        threads = sum(1 for p in Path("/proc").glob("[0-9]*/task/[0-9]*"))
        peak = list(map(max, peak, [(base.f_bfree-fs.f_bfree)*fs.f_frsize, base.f_ffree-fs.f_ffree, threads]))
        time.sleep(0.01)
    checks[stage] = proc.returncode == 0
Path("peak.json").write_text(json.dumps(peak))
Path("checks.json").write_text(json.dumps(checks))
