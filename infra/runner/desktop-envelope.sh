#!/bin/sh
# Host-side controller for Docker Desktop's cgroupfs driver. The capsule never
# mounts this filesystem. Only an empty, project-owned child can be retired.
set -eu
apply_action() (
set -eu
action=$1
id=$2
base=/sys/fs/cgroup/alunza-edu-local
case "$id" in *[!0-9a-f-]*|'') exit 2;; esac
[ "${#id}" -eq 36 ]
group=$base/$id
case "$action" in
  create)
    mkdir -p "$base"
    printf '%s\n' '+cpu +memory +pids' > "$base/cgroup.subtree_control"
    mkdir "$group"
    trap 'rmdir "$group" 2>/dev/null || true' EXIT
    printf '%s\n' '2147483648' > "$group/memory.max"
    printf '%s\n' 0 > "$group/memory.swap.max"
    printf '%s\n' '100000 100000' > "$group/cpu.max"
    printf '%s\n' '+cpu +memory +pids' > "$group/cgroup.subtree_control"
    trap - EXIT
    ;;
  verify)
    cid=$3
    case "$cid" in *[!0-9a-f]*|'') exit 2;; esac
    [ "${#cid}" -eq 64 ]
    [ "$(cat "$group/memory.max")" = 2147483648 ]
    [ "$(cat "$group/cpu.max")" = '100000 100000' ]
    [ "$(cat "$group/memory.swap.max")" = 0 ]
    [ "$(cat "$group/$cid/memory.max")" = 134217728 ]
    [ "$(cat "$group/$cid/memory.swap.max")" = 0 ]
    [ "$(cat "$group/$cid/cpu.max")" = '100000 100000' ]
    [ "$(cat "$group/$cid/pids.max")" = 32 ]
    grep -q '^populated 1$' "$group/$cid/cgroup.events"
    ;;
  close)
    [ ! -d "$group" ] || rmdir "$group"
    ;;
  reap)
    [ -d "$base" ] || exit 0
    now=$(date +%s)
    for candidate in "$base"/*; do
      [ -d "$candidate" ] || continue
      name=${candidate##*/}
      case "$name" in *[!0-9a-f-]*|'') continue;; esac
      [ "${#name}" -eq 36 ] || continue
      age=$((now - $(stat -c %Y "$candidate")))
      if [ "$age" -gt 600 ]; then rmdir "$candidate" 2>/dev/null || true; fi
    done
    ;;
  *) exit 2;;
esac
)

if [ "${1:-}" = serve ]; then
  while read -r ticket action group_id capsule extra; do
    case "$ticket" in *[!0-9]*|'') exit 2;; esac
    case "$action" in create|verify|close|reap) ;; *) exit 2;; esac
    [ -z "$extra" ]
    # Run each operation in its own shell with errexit. In particular, avoid
    # invoking the function inside an if/|| list, which suppresses errexit.
    set +e
    apply_action "$action" "$group_id" "$capsule"
    status=$?
    set -e
    printf '%s %s\n' "$ticket" "$status"
  done
else
  apply_action "$@"
fi
