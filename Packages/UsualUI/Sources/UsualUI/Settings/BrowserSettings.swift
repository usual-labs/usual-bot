import HermesKit
import SwiftUI

/// How a Bot's browser is shown on this device: one choice for every Bot, kept on the device.
struct BrowserSettings: View {
    @AppStorage(BrowserPicture.qualityKey) private var quality = BrowserPicture.Quality.standard.rawValue
    @AppStorage(BrowserPicture.densityKey) private var density = 1

    var body: some View {
        Section {
            row(
                selection: $quality, name: Text("Picture quality"),
                line: Text("Best is lossless and uses several times the data.")
            ) {
                Text("Data Saver").tag(BrowserPicture.Quality.dataSaver.rawValue)
                Text("Standard").tag(BrowserPicture.Quality.standard.rawValue)
                Text("Best").tag(BrowserPicture.Quality.best.rawValue)
            }
            row(
                selection: $density, name: Text("Pixel density"),
                line: Text("2× is sharper on high-resolution screens and uses about 4× the data.")
            ) {
                Text("1×").tag(1)
                Text("2×").tag(2)
            }
        } header: {
            // Says these change only the picture here, not the Bot's browser.
            Text("Watching a Bot's browser")
        }
    }

    /// A menu with its name and a grey line. iPhone's form put such a menu on a line of its own
    /// under them (`LabeledContent` too), so there it sits on the right, centred on both, as a
    /// switch does. The Mac's `SettingsRowStyle` already does that.
    @ViewBuilder private func row<Value: Hashable>(
        selection: Binding<Value>, name: Text, line: Text, @ViewBuilder options: () -> some View
    ) -> some View {
        #if os(iOS)
            HStack(spacing: 12) {
                // 4 pt is the gap a switch's two-line label leaves between them (iOS 26).
                VStack(alignment: .leading, spacing: 4) {
                    name
                    line.font(.subheadline).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Picker(selection: selection, content: options) { name }
                    .labelsHidden()
                    .fixedSize()
            }
        #else
            Picker(selection: selection, content: options) {
                name
                line
            }
            .clickable()
        #endif
    }
}
