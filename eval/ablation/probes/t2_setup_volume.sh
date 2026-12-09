#!/bin/bash
# Create and mount a small case-sensitive APFS volume for T2 probes. Prints the mount point.
set -euo pipefail
IMG="$HOME/.cache/ga4-ablation/cs.sparseimage"
MNT="$HOME/.cache/ga4-ablation/cs"
[ -f "$IMG" ] || hdiutil create -quiet -size 200m -fs "Case-sensitive APFS" -volname ga4cs -type SPARSE "${IMG%.sparseimage}" >/dev/null
mkdir -p "$MNT"
mount | grep -q " $MNT " || hdiutil attach -quiet -nobrowse -mountpoint "$MNT" "$IMG"
echo "$MNT"
