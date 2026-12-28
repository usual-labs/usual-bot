# Usual Bot: workspace structure

## Implemented today

- `Packages/HermesKit/` — Gateway auth, transport and domain state
- `Packages/UsualUI/` — Native screens and reusable UI
- `Packages/Tailnet/` — the iPhone's built-in Tailscale device (TailscaleKit, downloaded by checksum)
- `Packages/*/docs/agents/` — each package's KB

- `App/UsualBotApp.swift` — application entry
- `App/SignInPresenters.swift` — browser/web-auth presenters
- `App/BuiltInTailscale.swift` — Built-in Tailscale on iPhone; `App/BackgroundCheckIn.swift` —
  `BackgroundLink` and app-refresh check-ins; `App/AgentNotifications.swift` and
  `App/PushRegistration.swift` — local alerts and push registration
- `App/macOS/` — Mac-only shell: the ⌥Space hot key and Quick Message panel, desktop settings, and
  the scroll and switch benchmarks
- `App/Assets.xcassets` — the app icon (`AppIcon`; `AppIconDev`, its DEV-banded copy for Debug builds), the iPhone launch image (`LaunchMark`) and its
  background (`LaunchBackground`)
- `.github/workflows/ci.yml` — `scripts/check.sh` in one macOS job on pushes to main (`apple`,
  `macos`, `ios`), and on pushes and PRs one Linux job for the checks that need no Xcode (`plain`)
  and one for the web client and its image (`web`, `image`) (skipped for documentation-only
  changes; the macOS and `plain` jobs also for web-only ones), gated by the required `build` job; `.github/workflows/web-image.yml` publishes the web image on each upload's `vX.Y.Z` tag
- `scripts/check.sh` — the same checks locally (`--fast` skips the app builds and the image, and
  the trackpad event tests when the swipe is unchanged; `apple`, `plain`, `events`, `web`, `image`,
  `macos`, `ios` run one part);
  `scripts/xcode.sh` — picks the Xcode in `.xcode-version` for it and `testflight.sh`;
  `scripts/check-test-waits.sh` — rejects unexplained fixed sleeps in tests;
  `scripts/check-shortcuts.sh` (with `scripts/fixtures/HotKeyCheck.swift`) — checks the Mac hot
  keys; `scripts/changelog.sh` — release changelog; `.xcode-version` and `.swift-format` — the
  pinned Xcode and the lint rules; `.githooks/pre-commit`
  — optional lint of staged Swift files (`git config core.hooksPath .githooks`)
- `.github/CODEOWNERS` — requests a maintainer's review on workflows, signing, scripts, sign-in and
  tokens; the `main` ruleset requires a pull request and `build`, not a review, so a maintainer can
  merge their own
- `.github/triage/PLAYBOOK.md` and `.github/ISSUE_TEMPLATE/via-triage.yml` — support triage that a
  user runs in their own agent; linked from `docs/guides/troubleshooting.md`
- `CLAUDE.md` imports `AGENTS.md`; shared agent skills live in `.agents/skills`, linked from
  `.claude/skills`
- `Integrations/usual-bot/` — the one Hermes plugin the app uses, in every profile: it seals
  notifications per device and sends them to the relay, streams a real-profile Bot's headless
  browser and keeps that browser's Chrome flags in step, serves the terminal drawer's shell and secret
  prompts, and tells Bots in the app's chats where
  they are (Python, standard library plus Hermes and its `cryptography` and `aiohttp`; installed on
  the gateway, not built with the app). `Integrations/install-usual-bot.sh` installs it from a
  clone; `hermes-push/` and `hermes-browser/` keep only a README and an `install.sh` that runs it, for older
  apps' setup steps
- `Services/push-relay/` — the push relay at `push.usual.dev`: a Cloudflare Worker (plain JS, no
  dependencies) and D1, deployed with Wrangler, not built with the app
- `Services/updates/` — newer versions, for every app: a Cloudflare Worker (plain JS, no
  dependencies) and D1. At `bot.usual.dev` it asks App Store Connect for the latest TestFlight build
  of each platform, which TestFlight builds (`AppUpdate`) and web images ask it. At `updates.usual.dev`
  it gives the React Native app its new screens, and has the page that stops a version. Its README
  lists every address with what's sent and what comes back
- `NotificationService/` — the notification service extension that opens sealed pushes, embedded in
  the app; its settings are `Config/NotificationService*`
- `ShareExtension/` — the share extension (share sheet and the Mac's Share menu), embedded in the
  app; a host for UsualUI's `ShareView`, which sends with HermesKit's `ShareSender`. Its settings
  are `Config/ShareExtension*`
- `Widgets/` — the widget extension: "Waiting on you" on the Home Screen, Lock Screen and Mac
  desktop. It links only HermesKit, for `GlanceStore`. Its settings are `Config/Widgets*`
- `.github/workflows/zizmor.yml` — zizmor security lint of the workflows (pushes/PRs touching
  `.github/`), findings in code scanning; `.github/workflows/scorecard.yml` — OpenSSF Scorecard
  weekly and on pushes to main, publishes the README badge; `.github/dependabot.yml` — weekly grouped
  updates of the pinned actions (7-day cooldown); `.github/workflows/codeql.yml` — CodeQL for Swift
  (xcodebuild of the app on `xcode-27`, manual build mode; weekly and by hand) and Actions
  (also on PRs). A package-only SwiftPM scan misses `App/`; the tracked workflow builds the app with
  Xcode
- `scripts/release-numbers.mjs` — the one number a release's apps, web version and plugin carry, and the plugin's
  exact commit; every build reads it (`releaseNumbers`)
- `scripts/testflight.sh` — archives the Mac and iPhone apps with push and uploads them to
  TestFlight, the only way builds ship (`docs/guides/releasing.md`). The GitHub release workflow
  and the Homebrew cask in `usual-labs/homebrew-tap` were retired after 0.3.0
- `.github/workflows/testflight.yml` — runs `scripts/testflight.sh` by hand or nightly
  (`TESTFLIGHT_NIGHTLY`), signing with the `testflight` environment's certificates and profiles and
  uploading with an individual API key
- `.github/workflows/beta-review.yml` and `scripts/beta-review.mjs` — add a TestFlight build to the
  external group and submit it for beta review
- `Config/Shared.xcconfig` — shared Xcode settings
- `UsualBot.xcodeproj` — application project
- `design/avatars` — avatar reference and artwork
- `AGENTS.md`, `docs/agents/` and `design/` contain public software and asset documentation only;
  legal research, launch planning and private maintainer records stay outside the checkout
- `docs/guides/` — user and contributor guides (getting started, user guide, troubleshooting,
  architecture), linked from the README; `docs/screenshots/` — demo-mode screenshots they use
- `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`,
  `.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md` — open-source project files.
  When users would notice a change, update the matching guide and write the changelog entry in the
  pull request's description ([why](04-workspace-conventions.md#changelog)).

The `design/avatars/2026-10-24-hermes/` folder holds the Hermes doodle (a monochrome-doodle take
on the official Hermes app icon's headphone character), its prompt, source attribution and alpha
verification. It is the app's icon character: the app icon, the iPhone launch screen and the
sign-in/splash mark are derived from it, and the main Bot (`default`) wears `hermes-mark` framed as
the icon when it has no picture of its own. The full-size PNG and local reference files follow the
design asset ignore rules; the generated, smaller copies in the app and UsualUI are tracked.
A fresh clone builds with those tracked copies; no local artwork-generation script is required.
The copies of Nous Research's official icon (`references/`) were never
committed and must stay out of git: the repository holds only our drawing.

Do not treat generated copies, dependencies, fixtures, archives or sample snippets as independent shipped products. Their semantics remain with their owning source project.
