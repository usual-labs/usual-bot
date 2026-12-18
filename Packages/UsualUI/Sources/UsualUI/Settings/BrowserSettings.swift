import HermesKit
import SwiftUI

/// How a Bot's browser is shown on this device: one choice for every Bot, kept on the device.
struct BrowserSettings: View {
    @AppStorage(BrowserPicture.qualityKey) private var quality = BrowserPicture.Quality.standard.rawValue
    @AppStorage(BrowserPicture.densityKey) private var density = 1

    var body: some View {
        Section {
            Picker(selection: $quality) {
                Text("Data Saver").tag(BrowserPicture.Quality.dataSaver.rawValue)
                Text("Standard").tag(BrowserPicture.Quality.standard.rawValue)
                Text("Best").tag(BrowserPicture.Quality.best.rawValue)
            } label: {
                Text("Picture quality")
                Text("Best is lossless and uses several times the data.")
            }
            .clickable()
            Picker(selection: $density) {
                Text("1×").tag(1)
                Text("2×").tag(2)
            } label: {
                Text("Pixel density")
                Text("2× is sharper on high-resolution screens and uses about 4× the data.")
            }
            .clickable()
        } header: {
            // Says these change only the picture here, not the Bot's browser.
            Text("Watching a Bot's browser")
        }
    }
}
