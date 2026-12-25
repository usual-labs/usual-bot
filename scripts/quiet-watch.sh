#!/bin/sh
# CI only (check.sh calls it when CI=true): runs a command, passing its output through, and if it
# prints nothing for <limit> seconds, prints where the processes are stuck, ends them and fails.
# A HermesKit run once printed nothing for 39 minutes until the job's limit ended it, and its log
# said nothing about why (known-issues.md, "Tests").
#
# Usage: scripts/quiet-watch.sh <limit seconds> <command> [args...]
# USUALBOT_QUIET_LIMIT overrides the limit and USUALBOT_QUIET_SAMPLE the `sample` command, so the
# watch can be tried without `sample`, which asks for Developer Tools access on a Mac.
set -u
limit=${USUALBOT_QUIET_LIMIT:-$1}
shift
sampler=${USUALBOT_QUIET_SAMPLE:-sample}
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
out=$dir/out
: >"$out"

{
    "$@" 2>&1 &
    echo $! >"$dir/pid"
    wait $!
    echo $? >"$dir/status"
} | tee "$out" &
piped=$!

poll=10
[ "$limit" -lt "$poll" ] && poll=1
until [ -s "$dir/pid" ]; do sleep 1; done
pid=$(cat "$dir/pid")

# The command and everything it started, children first.
tree() {
    for child in $(pgrep -P "$1"); do tree "$child"; done
    echo "$1"
}

while [ ! -e "$dir/status" ]; do
    sleep "$poll"
    [ -e "$dir/status" ] && break
    quiet=$(($(date +%s) - $(stat -f %m "$out")))
    [ "$quiet" -lt "$limit" ] && continue

    pids=$(tree "$pid" | tr '\n' ' ')
    echo
    echo "==== No output for $quiet s from: $* ===="
    echo "---- Threads (ps -M) of $pids"
    # shellcheck disable=SC2086 # one PID a word
    ps -M -p "$(echo $pids | tr ' ' ',')"
    echo "---- The last 40 lines it printed"
    tail -n 40 "$out"
    echo "---- Tests that started and didn't finish"
    awk '
        / Test .* started\.$/ && !/ Test (case|run) / {
            name = $0; sub(/.* Test /, "", name); sub(/ started\.$/, "", name); open[name] = 1
        }
        / Test .* (passed|failed) after / && !/ Test case / {
            name = $0; sub(/.* Test /, "", name); sub(/ (with [0-9]+ test cases )?(passed|failed) after .*/, "", name)
            delete open[name]
        }
        END { for (name in open) print name }
    ' "$out" | sort
    # Last: it's the one step not yet tried on a runner, so if it hangs or is refused, the rest is
    # already in the log.
    for p in $pids; do
        case $(ps -o comm= -p "$p") in
            *swiftpm-testing* | *xctest*)
                echo "---- sample $p 5"
                if "$sampler" "$p" 5 -file "$dir/sample-$p.txt"; then
                    [ -f "$dir/sample-$p.txt" ] && cat "$dir/sample-$p.txt"
                else
                    echo "sample $p failed (exit $?)"
                fi
                ;;
        esac
    done
    echo "==== End of the evidence"

    # shellcheck disable=SC2086
    kill -TERM $pids 2>/dev/null
    sleep 5
    # shellcheck disable=SC2086
    kill -KILL $pids 2>/dev/null
    # Not waited for: a process that outlived its parent may still hold the pipe open.
    kill "$piped" 2>/dev/null
    if [ $((limit % 60)) -eq 0 ]; then said="$((limit / 60)) minutes"; else said="$limit seconds"; fi
    echo "No output for $said: see the sample above." >&2
    exit 1
done

wait "$piped"
exit "$(cat "$dir/status")"
