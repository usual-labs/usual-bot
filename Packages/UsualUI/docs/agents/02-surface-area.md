# UsualUI: user and caller surface

## Implemented today

RootView receives AppModel and a SignInPresenter. Signed-out/signing-in state renders FirstRunFlow (Welcome, then the address screen, Get Hermes or "Hermes runs on a computer"), or ConnectView alone while Add Gateway has a gateway to go back to; signed-in state renders ContactsSplitView, routing selected agents to threads and rooms to RoomPane. Creation of rooms delegates to AppModel; approval, /question and secret cards delegate to thread state, and so do vault cards; the profile's Vault page delegates to `VaultList`, and its Apps page to `MCPServerList` and `ConnectorList`. This package does not implement its own gateway transport or credential store.



Source anchors: `Package.swift`, `Sources/UsualUI/RootView.swift`, `Sources/UsualUI/Theme/Theme.swift`, `Sources/UsualUI/Thread/Composer.swift`, `Sources/UsualUI/Thread/ApprovalCard.swift`, `Sources/UsualUI/Room/RoomPane.swift`.
