# Sourced by scripts/testflight.sh; scripts/test-upload-retry.sh tests it.
#
# The first upload of a new version makes App Store Connect create that version, and an upload for
# the other platform minutes later can arrive while it still is. Apple then answers (2026-12-19):
#   This resource is currently being updated. An update initiated by another request is still in
#   progress. Please try again later.
# Only that answer is waited out. "Try again later" alone isn't matched: other failures say it too.

# Runs an upload command and, when it fails with that answer, waits and runs it again, once after
# each wait in UPLOAD_RETRY_WAITS (seconds; 1, 2, 4 and 8 minutes by default, 15 in all). Any other
# failure returns its exit code at once. UPLOAD_RETRY_SLEEP replaces `sleep`, for the tests.
upload_retrying() {
    retry_waits=${UPLOAD_RETRY_WAITS-60 120 240 480}
    retry_tries=$(($(echo $retry_waits | wc -w) + 1))
    retry_try=1
    retry_total=0
    retry_log=$(mktemp)
    while :; do
        # The output goes on to the log as it comes, and is kept to read Apple's answer from.
        { "$@" 2>&1 && echo 0 > "$retry_log.status" || echo $? > "$retry_log.status"; } | tee "$retry_log"
        retry_status=$(cat "$retry_log.status")
        if [ "$retry_status" -eq 0 ] ||
            ! grep -qF -e 'This resource is currently being updated' \
                -e 'An update initiated by another request is still in progress' "$retry_log"; then
            break
        fi
        if [ -z "$retry_waits" ]; then
            [ "$retry_try" -eq 1 ] ||
                echo "App Store Connect was still busy after $retry_try tries over $(retry_duration "$retry_total"). Giving up on this upload."
            break
        fi
        retry_wait=${retry_waits%% *}
        case "$retry_waits" in *' '*) retry_waits=${retry_waits#* } ;; *) retry_waits="" ;; esac
        retry_try=$((retry_try + 1))
        retry_total=$((retry_total + retry_wait))
        echo "App Store Connect is busy updating the app, probably with the version the other platform's upload made. Trying this upload again in $(retry_duration "$retry_wait") (try $retry_try of $retry_tries)."
        ${UPLOAD_RETRY_SLEEP:-sleep} "$retry_wait"
    done
    rm -f "$retry_log" "$retry_log.status"
    return "$retry_status"
}

retry_duration() {
    if [ "$1" -ge 60 ] && [ $(($1 % 60)) -eq 0 ]; then
        [ "$1" -eq 60 ] && echo "1 minute" || echo "$(($1 / 60)) minutes"
    else
        [ "$1" -eq 1 ] && echo "1 second" || echo "$1 seconds"
    fi
}
