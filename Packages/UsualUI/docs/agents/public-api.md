# UsualUI: public api

## Implemented today

The package exports the UsualUI library; the app imports RootView(model:presenter:), or RootView(model:presenter:connectOptions:gatewayMenu:) to add settings to the connect screen and items to the gateway menu, which on iPhone show on Settings' Gateway page (the iPhone app adds its Built-in Tailscale switch, shown in the connect screen's tailnet section until it's on, and Tailscale section). The connect screen's machines come from `AppModel.hermesFinder`, which the app sets: the built-in Tailscale's peers on iPhone, `HermesFinder.thisMac()` on the Mac, nothing in the demo unless `--demo-tailnet`. The Mac app also opens `AddPhoneWindow` from Usual Bot › Add iPhone…. Public Theme/RGB helpers support styling and parsing. HermesKit remains the domain/state dependency; views are not a separate persistence API.

Source anchors: `Package.swift`, `Sources/UsualUI/RootView.swift`, `Sources/UsualUI/Theme/Theme.swift`, `Sources/UsualUI/Thread/Composer.swift`, `Sources/UsualUI/Thread/ApprovalCard.swift`, `Sources/UsualUI/Room/RoomPane.swift`.
