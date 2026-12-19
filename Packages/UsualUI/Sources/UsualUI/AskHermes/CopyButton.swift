import SwiftUI

/// Copies a command, and says Copied for a moment.
struct CopyButton: View {
    let command: String
    let label: LocalizedStringKey
    @State private var copied = false

    var body: some View {
        Button(copied ? "Copied" : label) {
            Clipboard.copy(command)
            copied = true
            Task {
                try? await Task.sleep(for: .seconds(2))
                copied = false
            }
        }
        .buttonStyle(.clickable(.bordered))
        .controlSize(.small)
        .accessibilityHint(Text("Copy these commands"))
    }
}
