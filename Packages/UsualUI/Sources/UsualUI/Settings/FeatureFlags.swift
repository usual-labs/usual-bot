import SwiftUI

/// A feature being tried out, behind a switch in Settings › General › Labs, off until you turn it
/// on. To add one: a `static let` here, listed in `all`, and `@AppStorage(FeatureFlag.x.key)`
/// where the feature reads it.
struct FeatureFlag: Identifiable, Sendable {
    /// Its `UserDefaults` key.
    let key: String
    let title: LocalizedStringResource
    /// One line: what turning it on does.
    let detail: LocalizedStringResource
    /// Whether this platform has the feature; the others don't list it.
    var isAvailable = true

    var id: String { key }

    /// The Mac's rail of days and your messages beside a conversation (`ChatRail`). In Labs
    /// because a long chat's marks run together into a dark smudge.
    static let chatOutline: FeatureFlag = {
        #if os(macOS)
            let mac = true
        #else
            let mac = false
        #endif
        return FeatureFlag(
            key: "labs.chatOutline", title: "Show an outline beside long chats",
            detail: "A slim rail marks each day and each of your messages; click one to go there.",
            isAvailable: mac)
    }()

    static let all: [FeatureFlag] = [chatOutline]
}

/// Labs: a switch for each feature being tried out on this platform; nothing when there are none.
struct LabsSection: View {
    var body: some View {
        let flags = FeatureFlag.all.filter(\.isAvailable)
        if !flags.isEmpty {
            Section {
                ForEach(flags) { FlagToggle(flag: $0) }
            } header: {
                Text("Labs")
            } footer: {
                Text("Features being tried out. They may change or go away.")
            }
        }
    }
}

private struct FlagToggle: View {
    let flag: FeatureFlag
    @AppStorage private var isOn: Bool

    init(flag: FeatureFlag) {
        self.flag = flag
        _isOn = AppStorage(wrappedValue: false, flag.key)
    }

    var body: some View {
        Toggle(isOn: $isOn) {
            Text(flag.title)
            Text(flag.detail)
        }
    }
}
