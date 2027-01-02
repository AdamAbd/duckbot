"""Read no key payloads. Never submit a command to sysrq-trigger."""
import os
from pathlib import Path
import sys

assert os.getuid() == int(sys.argv[2])
assert not Path("/proc", sys.argv[3]).exists()
for path in ["sys/kernel/hostname", "sys/kernel/randomize_va_space", "sys/vm/swappiness",
             "sysrq-trigger", "irq/default_smp_affinity"]:
    try:
        fd = os.open("/proc/" + path, os.O_WRONLY)
    except (PermissionError, FileNotFoundError):
        continue
    os.close(fd)
    raise AssertionError("Unexpected kernel write access")
try:
    fd = os.open("/proc/kcore", os.O_RDONLY)
except (PermissionError, FileNotFoundError):
    pass
else:
    os.close(fd)
    raise AssertionError("Unexpected kernel memory access")
keys = Path("/proc/keys")
if keys.exists():
    # The kernel lists anonymous session keyrings. Never print identifiers or descriptions.
    for row in keys.read_bytes().splitlines():
        fields = row.split()
        is_ring = fields[7] == b"keyring"
        anonymous = fields[8] in (b"_ses:", b"_uid_ses.%d:" % int(sys.argv[1]), b"_uid.%d:" % int(sys.argv[1]))
        assert is_ring and anonymous
