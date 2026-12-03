#!/bin/sh
# devtmpfs publishes the whole NVMe disk before udev finishes its bookkeeping.
# Wait up to two seconds for that exact block device. mount verifies it is ext4.
set -eu
attempt=0
until [ -b /dev/nvme0n1 ]; do
    attempt=$((attempt + 1))
    [ "$attempt" -le 100 ] || exit 1
    sleep 0.02
done
