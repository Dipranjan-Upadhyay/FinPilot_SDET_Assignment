#!/usr/bin/env bash
# Samples CPU% and RSS of the API (node dist/main) and postgres every 2s. Usage: resources.sh <seconds> <out.csv>
echo "[resources] sampling api + postgres every 2s for $1s -> $2" >&2
end=$((SECONDS+$1)); echo "ts,api_cpu,api_rss_mb,pg_cpu_total,pg_rss_mb_total" > "$2"
while [ $SECONDS -lt $end ]; do
  a=$(ps -C node -o pid=,pcpu=,rss=,args= | grep "dist/main" | awk '{c+=$2; r+=$3} END {printf "%.1f,%.1f", c, r/1024}')
  p=$(ps -C postgres -o pcpu=,rss= | awk '{c+=$1; r+=$2} END {printf "%.1f,%.1f", c, r/1024}')
  echo "$(date -u +%T),$a,$p" >> "$2"; sleep 2
done
echo "[resources] done, $(( $1 / 2 )) samples written to $2" >&2
