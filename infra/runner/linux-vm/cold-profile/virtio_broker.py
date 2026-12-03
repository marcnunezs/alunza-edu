"""Same cold QEMU guest and guardian, with a dedicated paravirtual receipt console."""
import subprocess
import broker_base
import firmware_broker
from broker_base import Broker, Handler, Server
from protocol import Rejected


def receipt_console(command):
    serial=command.index('-serial')
    if command[serial+1]!='stdio' or command.count('-serial')!=1:
        raise Rejected('UNKNOWN_SERIAL_CONFIGURATION')
    return [*command[:serial],'-serial','null','-chardev','stdio,id=receipt,signal=off',
            '-device','virtio-serial-pci,id=receiptbus',
            '-device','virtconsole,chardev=receipt,bus=receiptbus.0',*command[serial+2:]]


def virtio_args(fds,boot_id):
    return receipt_console(firmware_broker.cold_args(fds,boot_id))


broker_base.vm_args=virtio_args
if __name__=='__main__':
    try:
        broker_base.main()
    except (Rejected,OSError,ValueError,KeyError,TypeError,subprocess.SubprocessError):
        raise SystemExit('LOCAL_VM_VIRTIO_PROFILE_FAILED')
