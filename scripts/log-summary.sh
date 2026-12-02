#!/bin/sh
# Ringkasan log backend 24 jam terakhir untuk Dashboard dan penyusunan DDCL (NFR3.44-NFR3.47).
# Jalankan dari akar repositori:  sh scripts/log-summary.sh
# Kode keluar 1 bila ada daftar yang gagal atau penolakan write_busy, supaya skrip lain bisa memakainya.
# Untuk menguji dengan log contoh:  sh scripts/log-summary.sh --stdin < contoh.log
set -eu

if [ "${1:-}" = "--stdin" ]; then
  raw=$(cat)
else
  raw=$(docker compose logs --since 24h --no-log-prefix backend 2>&1)
fi

# Hanya baris JSON log; awalan lain (mis. nama container) dibuang.
logs=$(printf '%s\n' "$raw" | sed -n 's/^[^{]*\({.*}\)[[:space:]]*$/\1/p')

count() {
  printf '%s\n' "$logs" | grep -c -- "$1" || true
}

list_lines=$(printf '%s\n' "$logs" | grep -F '"event":"ddcl.list"' || true)
count_list() {
  if [ -z "$list_lines" ]; then echo 0; return; fi
  printf '%s\n' "$list_lines" | grep -c -- "$1" || true
}

total=$(count_list '"event":"ddcl.list"')
slow=$(count_list '"level":"warn"')
failed=$(count_list '"level":"error"')
busy=$(count '"event":"write_busy"')
conflict=$(count '"event":"lock_conflict"')
errors=$(count '"level":"error"')

p95=$(printf '%s\n' "$list_lines" | sed -n 's/.*"durationMs":\([0-9][0-9]*\).*/\1/p' | sort -n | awk '
  { a[NR] = $1 }
  END {
    if (NR == 0) { print "-"; exit }
    i = int(NR * 0.95)
    if (i < NR * 0.95) i++
    print a[i]
  }')

echo "ddcl.list total:            $total"
echo "ddcl.list lambat (warn):    $slow"
echo "ddcl.list gagal (error):    $failed"
echo "write_busy:                 $busy"
echo "lock_conflict:              $conflict"
echo "baris tingkat error:        $errors"
echo "p95 durationMs ddcl.list:   $p95"

if [ "$failed" -gt 0 ] || [ "$busy" -gt 0 ]; then
  exit 1
fi
