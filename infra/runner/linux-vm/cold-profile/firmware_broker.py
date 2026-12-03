"""Installed as broker.py beside a byte-identical broker_base.py by prepare.py."""
import hashlib
import os
from pathlib import Path
import stat
import subprocess

import broker_base
from broker_base import Broker, Handler, Server
from protocol import Rejected, require

FIRMWARE = Path('/usr/share/qemu/qboot.rom')
FIRMWARE_SHA256 = '324775635733fb9f8a2628a99af288ddae256b29daf253254bb5dea64064e0f0'
original_vm_args = broker_base.vm_args


def cold_args(fds, boot_id):
    # The distro-owned ROM and its directories are immutable to the broker UID.
    require(FIRMWARE.resolve(strict=True)==FIRMWARE, 'FIRMWARE_PATH')
    for path in (FIRMWARE,*FIRMWARE.parents):
        st=path.lstat()
        require(st.st_uid==0 and st.st_mode & 0o022==0, 'FIRMWARE_OWNERSHIP')
    require(stat.S_ISREG(FIRMWARE.stat().st_mode) and FIRMWARE.stat().st_size==65536 and
            hashlib.sha256(FIRMWARE.read_bytes()).hexdigest()==FIRMWARE_SHA256,'FIRMWARE_DIGEST')
    command=original_vm_args(fds,boot_id)
    # qboot reads the 32-bit SMBIOS anchor. The guest checks its DMI
    # product UUID against the fresh boot UUID before accepting any input.
    machine=command.index('-machine')+1
    command[machine]+=',smbios-entry-point-type=32'
    return [command[0],'-bios',str(FIRMWARE),*command[1:]]


broker_base.vm_args=cold_args
if __name__=='__main__':
    try:
        broker_base.main()
    except (Rejected,OSError,ValueError,KeyError,TypeError,subprocess.SubprocessError):
        raise SystemExit('LOCAL_VM_COLD_PROFILE_FAILED')
