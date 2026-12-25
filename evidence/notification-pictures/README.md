# Notification pictures: Simulator stills

iPhone 27.2 Simulator (newest iOS here; no iPhone 17 Pro runtime), demo, dark.

The system asked to send notifications. The prompt was answered **Don't Allow**, so iOS posted
neither a banner nor a Notification Centre entry on `main` or on this head. Finch and Launch crew
still replied while the app was in the background.

The Simulator did not draw a Bot picture: notifications never appeared.

This branch adds Communication Notifications to `Config/UsualBot-iOS.entitlements` so the
Simulator build carries it. That change is not on the pull request.
