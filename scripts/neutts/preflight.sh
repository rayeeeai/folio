#!/bin/sh
# Read-only. Do not pull images, run containers, install tools or contact a cloud API.
set -eu
arch=$(uname -m)
printf 'CPU architecture: %s\n' "$arch"
case "$arch" in
  x86_64) flags="avx2" ;;
  aarch64|arm64) flags="asimddp asimdhp fphp" ;;
  *) echo 'Unsupported CPU architecture'; exit 1 ;;
esac
for feature in $flags; do
  grep -qw "$feature" /proc/cpuinfo || { echo "Missing CPU feature: $feature"; exit 1; }
done
printf 'CPU features present: %s\n' "$flags"
printf 'Visible CPUs: '; nproc
awk '/^MemAvailable:/ {print "Available RAM (MiB):", int($2/1024)}' /proc/meminfo
df -h "$HOME" /
for f in /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.current; do
  if [ -r "$f" ]; then printf '%s: ' "$f"; cat "$f"; fi
done
if [ "$(id -u)" = 0 ]; then echo 'Use a dedicated non-root account.'; fi
if command -v docker >/dev/null; then
  docker compose version || echo 'Compose v2 unavailable'
  docker --host unix:///var/run/docker.sock info --format 'Engine {{.ServerVersion}} CPU limits={{.CPUCfsQuota}} memory limits={{.MemoryLimit}} swap limits={{.SwapLimit}}' || echo 'Check Docker access'
else
  echo 'No Docker CLI. Do not install or change shared services automatically.'
fi
echo 'Check provider egress, CPU credits, disk charges and hard caps separately. No billing checks performed.'
