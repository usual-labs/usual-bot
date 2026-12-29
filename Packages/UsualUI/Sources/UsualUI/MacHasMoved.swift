#if os(macOS)
    import SwiftUI

    /// Everything this version's goodbye says.
    enum MovedWords {
        static var title: LocalizedStringKey { "Usual Bot has moved" }
        static var download: LocalizedStringKey {
            "New versions of Usual Bot for Mac won't be on TestFlight any more. You can download the newer version by clicking the link below."
        }
        static func stops(on day: String) -> LocalizedStringKey {
            "This version stops opening on \(day). Your chats are on your gateway, so they'll be in the new app. You just have to sign in again."
        }
        static var chats: LocalizedStringKey {
            "Your chats are on your gateway, so they'll be in the new app. You just have to sign in again."
        }
        static var link: LocalizedStringKey { "usual.dev/bot" }
        static var later: LocalizedStringKey { "Not Now" }
        static var get: LocalizedStringKey { "Download" }
        static let page = URL(string: "https://usual.dev/bot")!
    }

    /// When to show the goodbye, and the day TestFlight stops opening this build.
    enum MacHasMoved {
        static let hiddenKey = "macHasMovedHiddenOn"

        /// The day "Not Now" is remembered by: it asks again on the next one.
        static func day(_ date: Date, calendar: Calendar = .current) -> String {
            let parts = calendar.dateComponents([.year, .month, .day], from: date)
            return "\(parts.year ?? 0)-\(parts.month ?? 0)-\(parts.day ?? 0)"
        }

        /// TestFlight opens a build for 90 days. A build number is when it was made, in UTC
        /// (`202612291130`); a build made by hand has no such number, so no day.
        static func lastDay(build: String?) -> Date? {
            guard let build, build.count == 12, build.allSatisfy(\.isNumber) else { return nil }
            let format = DateFormatter()
            format.locale = Locale(identifier: "en_US_POSIX")
            format.timeZone = TimeZone(identifier: "UTC")
            format.dateFormat = "yyyyMMddHHmm"
            return format.date(from: build)?.addingTimeInterval(90 * 24 * 60 * 60)
        }
    }

    /// Fills the window when the app opens: the Mac app is a download now.
    struct MacHasMovedCover: View {
        let lastDay: Date?
        let later: () -> Void
        @Environment(\.openURL) private var openURL

        var body: some View {
            VStack(spacing: 0) {
                HermesMark()
                    .zoomedFrame(width: 120, height: 120)
                    .accessibilityHidden(true)
                Text(MovedWords.title)
                    .scaledFont(size: 22, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.top, 24)
                VStack(spacing: 12) {
                    Text(MovedWords.download)
                    Text(
                        lastDay.map { MovedWords.stops(on: $0.formatted(.dateTime.day().month(.wide))) }
                            ?? MovedWords.chats)
                    Button {
                        openURL(MovedWords.page)
                    } label: {
                        Text(MovedWords.link).underline().foregroundStyle(Theme.ink)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(.isLink)
                }
                .scaledFont(size: 14)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .zoomedFrame(maxWidth: 440)
                .padding(.top, 8)
                HStack(spacing: 12) {
                    Button(MovedWords.later, action: later)
                        .buttonStyle(.clickable(.bordered))
                        .keyboardShortcut(.cancelAction)
                    Button(MovedWords.get) { openURL(MovedWords.page) }
                        .buttonStyle(.inkProminent)
                        .keyboardShortcut(.defaultAction)
                }
                .buttonBorderShape(.capsule)
                .controlSize(.large)
                .padding(.top, 24)
            }
            .padding(24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.window)
            .ignoresSafeArea()
            .tint(Theme.ink)
        }
    }

    extension View {
        /// The main window's root: covered when it opens, once a day until the app is replaced. The
        /// lock comes first: it goes over this.
        public func saysMacHasMoved() -> some View {
            modifier(MacHasMovedCovering())
        }
    }

    private struct MacHasMovedCovering: ViewModifier {
        @AppStorage(MacHasMoved.hiddenKey) private var hiddenOn = ""
        /// Set when the window opens, so the cover never drops over a chat you're in.
        @State private var shows = false

        func body(content: Content) -> some View {
            content
                .disabled(shows)
                .accessibilityHidden(shows)
                .coversTooltips(shows)
                .overlay {
                    if shows {
                        MacHasMovedCover(
                            lastDay: MacHasMoved.lastDay(
                                build: Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String)
                        ) {
                            hiddenOn = MacHasMoved.day(Date())
                            shows = false
                        }
                        .appPreferences()
                    }
                }
                .onAppear { shows = hiddenOn != MacHasMoved.day(Date()) }
        }
    }
#endif
