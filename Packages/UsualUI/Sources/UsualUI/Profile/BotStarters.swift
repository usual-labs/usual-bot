import CoreGraphics
import Foundation
import HermesKit
import ImageIO
import UniformTypeIdentifiers

/// What a new Bot can be for: the chips of "What should it help with?" and New Bot's quick
/// starts. Each fills in a name from the drawn characters, that character as its picture, and a
/// one-line role, which becomes the Bot's description and `SOUL.md` line as Create's "What it's
/// for" does. An empty chat offers the role's three things to try: fixed text, not a model call.
enum BotStarter: String, CaseIterable, Identifiable, Sendable {
    case inbox, research, writing, coding, home, chat

    var id: String { rawValue }

    /// The chip's label.
    var title: String {
        switch self {
        case .inbox: String(localized: "Inbox & calendar")
        case .research: String(localized: "Research")
        case .writing: String(localized: "Writing")
        case .coding: String(localized: "Coding")
        case .home: String(localized: "Home & errands")
        case .chat: String(localized: "Just chat")
        }
    }

    /// The characters (`AvatarStyle.characters`) it's named after, first choice first; the next
    /// one is used when a Bot already has the name.
    var characters: [String] {
        switch self {
        case .inbox: ["kite", "tally", "dot"]
        case .research: ["pip", "sift", "lumen"]
        case .writing: ["quill", "fable", "vellum"]
        case .coding: ["tinker", "sprocket", "toggle"]
        case .home: ["moss", "sprig", "bento"]
        case .chat: ["finch", "echo", "nova"]
        }
    }

    var role: String {
        switch self {
        case .inbox: String(localized: "Keeps your inbox and calendar in order.")
        case .research: String(localized: "Finds things out and sums them up.")
        case .writing: String(localized: "Helps you write and polish.")
        case .coding: String(localized: "Writes, explains and fixes code.")
        case .home: String(localized: "Plans meals, lists and errands.")
        case .chat: String(localized: "Here to talk things through.")
        }
    }

    /// Three things to try in an empty chat.
    var suggestions: [String] {
        switch self {
        case .inbox:
            [
                String(localized: "What's on my calendar this week?"),
                String(localized: "Sum up my unread email"),
                String(localized: "Find a time for a call on Friday"),
            ]
        case .research:
            [
                String(localized: "Compare two phones for me"),
                String(localized: "Sum up a link I paste"),
                String(localized: "What's new in AI this week?"),
            ]
        case .writing:
            [
                String(localized: "Tighten a paragraph I paste"),
                String(localized: "Draft a polite no to an invite"),
                String(localized: "Give me three titles for a post"),
            ]
        case .coding:
            [
                String(localized: "Explain some code I paste"),
                String(localized: "Write a script to rename my photos"),
                String(localized: "Why does this error happen?"),
            ]
        case .home:
            [
                String(localized: "Plan three easy dinners"),
                String(localized: "Make a packing list for a weekend away"),
                String(localized: "Make this week's shopping list"),
            ]
        case .chat:
            [
                String(localized: "Tell me something surprising"),
                String(localized: "Help me think through a decision"),
                String(localized: "What can you do?"),
            ]
        }
    }

    /// The name and character to fill in: the first character whose name no Bot has, else the
    /// first one numbered ("Pip 2").
    func pick(avoiding taken: Set<String>) -> (name: String, character: String) {
        let free = { (name: String) in BotName(name).problem(taken: taken) == nil }
        for character in characters where free(character.capitalized) {
            return (character.capitalized, character)
        }
        let first = characters[0]
        let number = (2...).first { free("\(first.capitalized) \($0)") } ?? 2
        return ("\(first.capitalized) \(number)", first)
    }

    /// The starter a Bot was made from, by its description: a Bot whose role was changed, or one
    /// made outside the app, is `nil`, and its empty chat offers "Just chat"'s things to try.
    static func matching(description: String?) -> BotStarter? {
        guard let description = description?.trimmingCharacters(in: .whitespacesAndNewlines),
            !description.isEmpty
        else { return nil }
        return allCases.first { $0.role == description }
    }

    /// What an empty chat with a Bot described as `description` offers to try.
    static func suggestions(for description: String?) -> [String] {
        (matching(description: description) ?? .chat).suggestions
    }

    /// The character drawn as the app draws a face (`AgentAvatar`): on its colour at 28% over
    /// white, a little larger than the circle so it fills it. A PNG, square, for Create to upload,
    /// so the Bot wears it in every app. `nil` if the art isn't in the bundle.
    static func picture(of character: String) -> Data? {
        guard let url = Bundle.module.url(forResource: "avatar-\(character)", withExtension: "png"),
            let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            let art = CGImageSourceCreateImageAtIndex(source, 0, nil)
        else { return nil }
        let edge = 512
        guard
            let context = CGContext(
                data: nil, width: edge, height: edge, bitsPerComponent: 8, bytesPerRow: 0,
                space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        let palette = Theme.agentColors
        let tint = palette[AvatarStyle(seed: character, paletteCount: palette.count).paletteIndex]
        let mix = { (channel: Double) in 1 - 0.28 * (1 - channel) }
        context.setFillColor(red: mix(tint.red), green: mix(tint.green), blue: mix(tint.blue), alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: edge, height: edge))
        context.interpolationQuality = .high
        let side = Double(edge) * 1.15
        let inset = (Double(edge) - side) / 2
        context.draw(art, in: CGRect(x: inset, y: inset, width: side, height: side))
        let output = NSMutableData()
        guard let image = context.makeImage(),
            let destination = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }
}
