---
name: testflight-upload
description: Upload the newest commit on main to TestFlight as its own version, tag it and hand the build to external testers, the same way from any maintainer's Mac. Use for the nightly upload, or when asked to upload, release or push main to TestFlight. Every upload is a release; docs/guides/releasing.md has the rest.
---

# Upload main to TestFlight

This uploads `origin/main` as a new version, tags its commit with it (`v0.8.4`), and submits it for
the external group's beta review. Every upload is a release: there's no other kind.
`scripts/version.sh` picks the version from what merged since the last upload's tag: the next minor
when a pull request has an `Added` changelog entry, the next patch otherwise. Don't work out or
change the version yourself; report what the script says.

The tag also publishes the same build of Usual Bot for the web, as the Docker image
`ghcr.io/usual-labs/usual-bot-web:<version>`, `:<build>` and `:latest` (the Web image workflow).
What to Test is made from the merged pull requests' changelog entries. Every step is a script or a
fixed command, so whoever runs it gets the same version, build and What to Test.

It needs a Mac with:

- Xcode signed in to an Admin or the Account Holder of the team (releasing.md, one-time setup).
- The team ID in `DEVELOPMENT_TEAM`. Ask the maintainer if it isn't set.
- `gh` signed in with write access to `usual-labs/usual-bot`, to read the pull requests, push a tag
  and run the Beta Review workflow.
- The Mac awake and unlocked throughout. Signing can't reach the keychain otherwise.

## Rules

- Build only in a temporary worktree of `origin/main`, never in a checkout someone works in. Local
  changes must not ship, and others may be editing it.
- Stop only processes you started.
- Don't retry a failed step. Report it as below. An upload that worked still counts when beta review
  fails. `scripts/testflight.sh` itself tries an upload again, for up to 15 minutes, when App Store
  Connect says it's busy updating the app; don't run it again on top of that.
- Submitting for beta review is part of this skill. Being asked to run it is the go-ahead.
- A major version, or a minor one without an `Added` entry, only when you're asked for it: then set
  `VERSION_BUMP=major` (or `minor`) for step 5's script and nothing else.

## Steps

`REPO` is the repository's main checkout.

1. Run `git -C "$REPO" fetch origin main --tags` and set `SHA` to
   `git -C "$REPO" rev-parse origin/main`.
2. If `pgrep -fl 'scripts/testflight.sh|xcodebuild archive'` finds one, say so and stop: two
   archives at once fight over signing.
3. Make the worktree:
   `TMP=$(mktemp -d) && WT=$TMP/usual-bot && git -C "$REPO" worktree add --detach "$WT" "$SHA"`.
4. In `$WT`, set `PREV` to `scripts/version.sh --last`, the commit the last upload built. If `PREV`
   is `SHA`, nothing is new: say "Nothing new on main since <short SHA>; no upload.", do step 11 and
   stop. Go on only if you were asked to upload this commit again.
5. In `$WT`, run `scripts/testflight.sh > "$TMP/upload.log" 2>&1` in the background and wait for it
   to exit. It works out the version, logging which rule picked it in a line starting
   `Usual Bot <version> is the next`, then archives and uploads the Mac and iPhone apps, usually in
   10 to 30 minutes; allow 90 minutes, since a busy App Store Connect can add
   15 minutes of waiting and four more tries. Each platform that went up logs a line
   `Uploaded Usual Bot <version> (<build>) for <platform>`.
6. If it exited non-zero, skip to Reporting: a **half upload** when the log has one `Uploaded`
   line, an **upload failure** when it has none.
7. Set `VERSION` and `BUILD` from the log's `Uploaded Usual Bot <version> (<build>) for` lines. In `$WT`,
   tag the commit with the script, which names the tag and puts the build in its message, and push
   that tag from `REPO`:
   `TAG=$(scripts/version.sh --tag "$VERSION" "$BUILD") && git -C "$REPO" push origin "refs/tags/$TAG"`.
   The next upload's version and What to Test start after this tag, and a build number a tester
   reports finds its commit by the message. The tag starts the Web image workflow; step 10 waits
   for it.
8. In `$WT`, run `scripts/changelog.sh --what-to-test --since "$PREV" > "$TMP/what-to-test.txt"`.
   Use its output as it is: don't reword, add or drop lines. Keep what it printed on stderr for the
   report. If it exited non-zero, skip step 9 and report beta review as not submitted, with its
   last stderr line: the build and tag stand.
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

## Finishing a half upload

Only when asked, and only if no upload has been tagged since the half upload's (`scripts/version.sh
--last` is still older than its commit): otherwise a later version has both apps and there's
nothing to finish. Take `SHA`, `VERSION`, `BUILD` and the missing platform from the half upload's
report. Do steps 2 to 4 with that `SHA` instead of `origin/main`'s, then step 5 with
`TESTFLIGHT_VERSION="$VERSION" TESTFLIGHT_BUILD="$BUILD" scripts/testflight.sh <platform>`, which
archives and uploads only that platform. Then steps 6 to 11 as usual: the tag and beta review cover
both apps, since both now have that build.

## Reporting

- **Uploaded:**
  - First, the version, build and short SHA, then the rule that picked the version, both from the
    log: "Usual Bot 0.9.0 (202612182330), abc1234. Minor: Added entries in #201." or "… Patch: fixes
    only, no Added entry."
  - The tag, or that its push was refused, with git's error line. The tag stays in `REPO`; a
    maintainer with the ruleset's bypass pushes it with
    `git push origin refs/tags/<tag>`. Until it's pushed, the web image isn't published, and an
    upload from another Mac would take the same version again.
  - `git log --oneline "$PREV..$SHA"`.
  - The What to Test text, and the pull requests `changelog.sh` named as having no entry.
  - The lines of `gh run view <id> -R usual-labs/usual-bot --log` that start with "Internal group",
    "External group", "Public link", "mac " or "iphone ", without the log prefix. The external
    group's line has its tester count, or why the count couldn't be read.
  - The web image: "Published ghcr.io/usual-labs/usual-bot-web:<version>, :<build> and :latest", or that it
    failed, with the run's URL and the failing step from `gh run view <id> -R usual-labs/usual-bot --log-failed | tail -20`,
    or that no run started.
- **Beta review failed:** its error line and the run's URL. Nothing is undone: internal testers
  have the build already.
- **Web image failed:** report it as above. Nothing is undone, and the TestFlight upload stands. A
  maintainer can run it again from the run's page.
- **Half upload** (one platform up, the other not): don't tag and don't ask for beta review.
  - First line, plain: "iPhone app not uploaded. Usual Bot 0.9.1 (202612192230), abc1234, is on
    TestFlight for the Mac only." (or the other way round).
  - The exit code and the matching lines from `grep -iE 'error|failed|ITMS' "$TMP/upload.log"`.
  - "Not tagged, so the next nightly uploads both apps again, under the same version unless an
    Added entry merges first. To finish this one sooner, ask for it to be finished."
  - Internal testers on the platform that went up have the build already.
  - "Before finishing it, check App Store Connect for the missing platform's build <BUILD>: an
    upload Apple answered as busy may have gone through, and then the retry is refused as a
    duplicate and the platform reads missing when it's up."
- **Upload failed:** the exit code and the matching lines from
  `grep -iE 'error|failed|ITMS' "$TMP/upload.log"`. No tag was made, so the next upload takes the
  same version. `errSecInteractionNotAllowed`, or another keychain or codesign error, means the Mac
  was probably locked or asleep.

The internal group gets every build by itself. External testers get it when Apple approves it.
Every upload is a new version, and Apple gives the first build of each version a full beta review,
so expect up to a day each time.
