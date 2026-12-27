import SwiftUI

/// Who there is to message, as the app last wrote it (`DesktopRoster` in Web/shared/desktopTrials.ts):
/// the Share menu's list and what Shortcuts offers, without starting the app.
struct Roster: Decodable {
    struct Chat: Decodable, Identifiable, Hashable {
        let id: String
        let name: String
        let isRoom: Bool
        /// `#RRGGBB`.
        let tint: String
    }

    let signedIn: Bool
    let gateway: String
    /// When there are two gateways to tell apart.
    let gatewayName: String?
    /// In the sidebar's order.
    let chats: [Chat]
    /// Their IDs, the ones you message most first.
    let often: [String]

    static func read() -> Roster? {
        guard let url = SharedFolder.url?.appending(path: "roster.json"), let data = try? Data(contentsOf: url)
        else { return nil }
        return try? JSONDecoder().decode(Roster.self, from: data)
    }

    var mostMessagedFirst: [Chat] {
        let byID = Dictionary(chats.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return often.compactMap { byID[$0] }
    }
}

extension Color {
    /// `#RRGGBB`, or grey for anything else.
    init(hex: String) {
        guard hex.count == 7, let value = UInt32(hex.dropFirst(), radix: 16) else {
            self = .gray
            return
        }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255)
    }
}

/// A Bot's avatar as the app drew it, or its colour and initial where the app hasn't; a room as its
/// colour and two people.
struct ChatPicture: View {
    let id: String
    let name: String
    let tint: String
    let isRoom: Bool
    var size: CGFloat = 26

    @Environment(\.colorScheme) private var colorScheme

    init(_ chat: Roster.Chat, size: CGFloat = 26) {
        id = chat.id
        name = chat.name
        tint = chat.tint
        isRoom = chat.isRoom
        self.size = size
    }

    var body: some View {
        Group {
            if !isRoom, let picture = Self.picture(of: id, dark: colorScheme == .dark) {
                Image(nsImage: picture).resizable().interpolation(.high).scaledToFill()
            } else {
                Circle().fill(Color(hex: tint).gradient).overlay {
                    if isRoom {
                        Image(systemName: "person.2.fill").font(.system(size: size * 0.42, weight: .semibold))
                    } else {
                        Text(name.prefix(1).uppercased())
                            .font(.system(size: size * 0.5, weight: .semibold, design: .rounded))
                    }
                }
                .foregroundStyle(.white)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }

    /// The file's name is `pictureName` in Desktop/src/mac/roster.ts.
    private static func picture(of id: String, dark: Bool) -> NSImage? {
        let name = id.utf8.map { byte in
            let isPlain = (0x30...0x39).contains(byte) || (0x41...0x5A).contains(byte) || (0x61...0x7A).contains(byte)
            return isPlain ? String(UnicodeScalar(byte)) : String(format: "_%02x", byte)
        }.joined()
        guard let url = SharedFolder.url?.appending(path: "Pictures/\(name)-\(dark ? "dark" : "light").png")
        else { return nil }
        return NSImage(contentsOf: url)
    }
}
