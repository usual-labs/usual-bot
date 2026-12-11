---
name: testflight-upload
description: Upload the newest commit on main to TestFlight and hand the build to external testers, the same way from any maintainer's Mac. Use for the nightly upload, or when asked to upload or push main to TestFlight. Making a release (changelog, version, tag) is in docs/guides/releasing.md.
---

# Upload main to TestFlight

This uploads `origin/main` as a new build of the version in `Config/Shared.xcconfig`, tags its
commit `testflight/<build>`, and submits it for the external group's beta review. The tag also
publishes the same build of Usual Bot for the web, as the Docker image
`ghcr.io/usual-labs/usual-bot-web:<build>` and `:latest` (the Web image workflow). What to Test is
made from the merged pull requests' changelog entries. Every step is a script or a fixed command,
so whoever runs it gets the same build and the same What to Test.

It needs a Mac with:

- Xcode signed in to an Admin or the Account Holder of the team (releasing.md, one-time setup).
- The team ID in `DEVELOPMENT_TEAM`. Ask the maintainer if it isn't set.
- `gh` signed in with write access to `usual-labs/usual-bot`, to push a tag and run the Beta Review
  workflow.
- The Mac awake and unlocked throughout. Signing can't reach the keychain otherwise.

## Rules

- Build only in a temporary worktree of `origin/main`, never in a checkout someone works in. Local
  changes must not ship, and others may be editing it.
- Stop only processes you started.
- Don't retry a failed step. Report it as below. An upload that worked still counts when beta review
  fails.
- Submitting for beta review is part of this skill. Being asked to run it is the go-ahead.

## Steps

`REPO` is the repository's main checkout.

1. Run `git -C "$REPO" fetch origin main --tags`. Set:
   - `SHA` to `git -C "$REPO" rev-parse origin/main`.
   - `LAST` to the newest upload tag:
     `git -C "$REPO" tag -l 'testflight/*' --sort=-version:refname | head -1`.
   - `PREV` to its commit, `git -C "$REPO" rev-parse "$LAST^{commit}"`, or empty when there's no
     tag.
2. If `PREV` is `SHA`, nothing is new. Say "Nothing new on main since <short SHA> (build <LAST's
   number>); no upload." and stop. Go on only if you were asked to upload this commit again.
3. If `pgrep -fl 'scripts/testflight.sh|xcodebuild archive'` finds one, say so and stop: two
   archives at once fight over signing.
4. Make the worktree:
   `TMP=$(mktemp -d) && WT=$TMP/usual-bot && git -C "$REPO" worktree add --detach "$WT" "$SHA"`.
5. In `$WT`, run `scripts/testflight.sh > "$TMP/upload.log" 2>&1` in the background and wait for it
   to exit. It archives and uploads the Mac and iPhone apps, usually in 10 to 30 minutes; allow an
   hour.
6. If it exited non-zero, skip to Reporting.
7. Set `BUILD` to the build number in the log's `Usual Bot <version> (<build>) for mac` line. Tag
   and push the commit:
   `git -C "$REPO" tag "testflight/$BUILD" "$SHA" && git -C "$REPO" push origin "refs/tags/testflight/$BUILD"`.
   The next upload starts its What to Test after this tag. A build number a tester reports finds its
   commit by it. The tag starts the Web image workflow; step 10 waits for it.
8. In `$WT`, run `scripts/changelog.sh --what-to-test ${PREV:+--since "$PREV"} > "$TMP/what-to-test.txt"`.
   Without `PREV` it covers everything since the last release. Use its output as it is: don't
   reword, add or drop lines. Keep what it printed on stderr for the report.
9. Run `gh workflow run beta-review.yml -R usual-labs/usual-bot --ref main -f build="$BUILD" -f submit=true -f what_to_test="$(cat "$TMP/what-to-test.txt")"`.
   A few seconds later, get its run ID with
   `gh run list -R usual-labs/usual-bot --workflow beta-review.yml --limit 1 --json databaseId -q '.[0].databaseId'`.
   Run `gh run watch <id> -R usual-labs/usual-bot --exit-status > /dev/null` in the background and
   wait for it, up to 80 minutes. It waits while Apple processes the build.
10. Get the Web image run the tag started:
    `gh run list -R usual-labs/usual-bot --workflow web-image.yml --limit 10 --json databaseId,headSha -q ".[] | select(.headSha == \"$SHA\") | .databaseId" | head -1`.
    If there's none yet, look again a minute later, up to five times. Run
    `gh run watch <id> -R usual-labs/usual-bot --exit-status > /dev/null` in the background, alongside
    step 9's, and wait for it, up to 60 minutes.
11. Always, after gathering what Reporting needs:
    `git -C "$REPO" worktree remove --force "$WT" && rm -rf "$TMP"`.

## Reporting

- **Uploaded:**
  - The version and build from the log's `Usual Bot … for` lines, and the short SHA.
  - `git log --oneline "$PREV..$SHA"`, or the last 10 commits without `PREV`.
  - Any `Warning:` lines from the log. A released version number means main wasn't moved to the
    next version after the release.
  - The What to Test text, and the pull requests `changelog.sh` named as having no entry.
  - The lines of `gh run view <id> -R usual-labs/usual-bot --log` that start with "Internal group",
    "External group", "mac " or "iphone ", without the log prefix.
  - The web image: "Published ghcr.io/usual-labs/usual-bot-web:<build> and :latest", or that it
    failed, with the run's URL and the failing step from `gh run view <id> -R usual-labs/usual-bot --log-failed | tail -20`,
    or that no run started.
- **Beta review failed:** its error line and the run's URL. Nothing is undone: internal testers
  have the build already.
- **Web image failed:** report it as above. Nothing is undone, and the TestFlight upload stands. A
  maintainer can run it again from the run's page.
- **Upload failed:** the exit code and the matching lines from
  `grep -iE 'error|failed|ITMS' "$TMP/upload.log"`. No tag was made. `errSecInteractionNotAllowed`,
  or another keychain or codesign error, means the Mac was probably locked or asleep.

The internal group gets every build by itself. External testers get it when Apple approves it. The
first build of a new version takes about a day, and later ones are usually quicker.
