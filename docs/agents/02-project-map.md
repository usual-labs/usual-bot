# Usual Bot: project routing map

## Implemented today

| Project | Path | Responsibility / change here when | Boundary |
|---|---|---|---|
| HermesKit | [Packages/HermesKit](../../Packages/HermesKit/AGENTS.md) | Gateway auth, transport and domain state | Foundation library; no UI ownership |
| UsualUI | [Packages/UsualUI](../../Packages/UsualUI/AGENTS.md) | Native screens and reusable UI | Depends on HermesKit |
| Tailnet | Packages/Tailnet | The iPhone's built-in Tailscale device (TailscaleKit wrapper), used by `App/BuiltInTailscale.swift`; see decisions.md › Built-in Tailscale | Links on both platforms, but TailscaleKit is an iOS-only dependency, from a `usual-labs/tailscalekit-build` release by URL and checksum. No KB of its own |
| Native app shell | App/, NotificationService/, ShareExtension/, Widgets/, Shared/, Config/, UsualBot.xcodeproj/ | App lifecycle, platform sign-in presenters, the notification, share and widget extensions, signing and Xcode target settings | App composes UsualUI, HermesKit and Tailnet; does not own their domain implementation |
| Web client | [Web](../../Web/AGENTS.md) | Usual Bot in a browser: the page (React, ported from UsualUI and HermesKit) and its Hono server, shipped as a Docker image; see web.md | Talks to gateways only through its own server; shares no code with the Apple apps, only fixtures and artwork |
| Usual Bot Desktop (experiment) | [Desktop](../../Desktop/AGENTS.md) | The web client in an Electron window on the Mac: its menus, keys, Dock, notifications, the menu bar item, ⌥Space panel and app lock, the Swift helper and extensions (Share, Shortcuts, widget), and the web server run inside it; see desktop.md | Runs `Web/`'s page and server as built; changes to them go in Web/ behind `isDesktop`. Not shipped; the SwiftUI Mac app is unaffected |
| Usual Bot Mobile (moving over) | [Mobile](../../Mobile/AGENTS.md) | The iPhone app in React Native, to take the SwiftUI app's place once it has all of it and has been used for real; the riskiest parts are trials with a log | Draws its own screens over `Web/`'s models and chat rules, and signs in with its server's code, read from `Web/`. Not shipped; the SwiftUI iPhone app is unaffected |
| Gateway plugin | Integrations/usual-bot | The Hermes plugin the app uses (push, Bot browser and terminal, chat context); Python | Installed on the gateway, not built with the app |
| Services | Services/push-relay, Services/updates | The push relay, and everything the apps ask about newer versions: the update check for TestFlight builds and web images, and Mobile's new screens; Cloudflare Workers | Deployed with Wrangler, not built with the app |

Read the chosen child AGENTS.md and KB before editing. Child docs own detailed APIs and local conventions.
