import HermesKit
import SwiftUI

/// Stop didn't reach Hermes, so the reply runs on. Retry asks again; the bar goes once the reply
/// ends, however it ends.
struct StopFailedBar: View {
    let thread: ChatThread

    var body: some View {
        if let failure = thread.stopFailure {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "exclamationmark.circle.fill")
                    .zoomedFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                Text("Couldn't stop the reply: \(failure)")
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                Spacer(minLength: 0)
                Button("Retry") { thread.stop() }
                    .buttonStyle(.clickable(.borderless))
                    .scaledFont(size: 12.5, weight: .semibold)
                    .disabled(!thread.canSend)
                    .accessibilityLabel(Text("Retry Stop"))
                    .accessibilityHint(Text("Tries to stop the reply again"))
            }
            .padding(.leading, 14)
            .padding(.trailing, 10)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            #if os(macOS)
                .composerOverBox()
            #else
                .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            #endif
            .accessibilityElement(children: .contain)
        }
    }
}
