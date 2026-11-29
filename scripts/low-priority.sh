# Sourced first by check.sh and testflight.sh. On your Mac, runs the rest of the script at Utility
# QoS, so a Hermes gateway on the same Mac keeps answering the app while it builds: launchd runs the
# gateway at Utility, and a build at the usual priority left it 5–7 times slower. At Utility the
# two share the cores, and on an idle Mac a build takes no longer. Not background (`taskpolicy -b`): that
# runs on the efficiency cores only, and took the HermesKit tests from 5 s to over 3 minutes.
# USUALBOT_FULL_SPEED=1 runs at the usual priority; so does CI.
if [ -z "${CI:-}" ] && [ -z "${USUALBOT_FULL_SPEED:-}" ] && [ -z "${USUALBOT_LOW_PRIORITY:-}" ] \
    && command -v taskpolicy >/dev/null 2>&1; then
    USUALBOT_LOW_PRIORITY=1 exec taskpolicy -c utility "$0" "$@"
fi
