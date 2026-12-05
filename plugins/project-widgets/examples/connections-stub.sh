#!/bin/sh
# Stand-in for a real connection check: prints a "status" widget with made-up latencies, one host
# sometimes timing out. Attach it with
#   bb widgets producer --project <project> --id connections --command '<path>/connections-stub.sh' --every 5 --when watched
row() {
  ms=$(( $(od -An -N2 -tu2 /dev/urandom | tr -d ' ') % 140 + 12 ))
  if [ "$2" = flaky ] && [ $(( ms % 4 )) -eq 0 ]; then
    printf '{"label":"%s","value":"timeout","tone":"bad","detail":"no answer in 2 s"}' "$1"
  elif [ "$ms" -gt 110 ]; then
    printf '{"label":"%s","value":"%s ms","tone":"warn"}' "$1" "$ms"
  else
    printf '{"label":"%s","value":"%s ms","tone":"good"}' "$1" "$ms"
  fi
}
printf '{"kind":"status","title":"Connections (stub)","staleAfter":30,"order":1,"data":{"items":[%s,%s,%s]}}\n' \
  "$(row msk-1)" "$(row ams-2 flaky)" "$(row fra-3)"
