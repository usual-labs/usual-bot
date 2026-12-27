import Foundation

/// A language the Mac's speech recognizer knows.
public struct SpeechLanguage: Codable, Equatable, Sendable {
    /// A BCP 47 tag, `en-GB`.
    public let tag: String
    public let name: String

    public init(tag: String, name: String) {
        self.tag = tag
        self.name = name
    }
}

/// A voice installed on the Mac.
public struct SpeechVoice: Codable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let lang: String
    /// 1 as it came, 2 Enhanced, 3 Premium.
    public let quality: Int

    public init(id: String, name: String, lang: String, quality: Int) {
        self.id = id
        self.name = name
        self.lang = lang
        self.quality = quality
    }

    /// Best quality first, then by name: the Mac app's order (`CallSettings.voices`).
    public static func ordered(_ voices: [SpeechVoice]) -> [SpeechVoice] {
        voices.sorted { ($0.quality, $1.name) > ($1.quality, $0.name) }
    }

    /// The chosen voice if it's installed for `language`, else the best one there is for it.
    public static func pick(_ chosen: String?, for language: String, from voices: [SpeechVoice]) -> SpeechVoice? {
        let code = languageCode(language)
        let matching = ordered(voices.filter { languageCode($0.lang) == code })
        return matching.first { $0.id == chosen } ?? matching.first
    }

    private static func languageCode(_ identifier: String) -> String? {
        Locale(identifier: identifier).language.languageCode?.identifier
    }
}

/// Sound between the page and Apple's frameworks: 16-bit little-endian on the line, floats here.
public enum PCM16 {
    public static func floats(_ data: Data) -> [Float] {
        let bytes = [UInt8](data)
        return stride(from: 0, to: bytes.count - bytes.count % 2, by: 2).map {
            Float(Int16(bitPattern: UInt16(bytes[$0]) | UInt16(bytes[$0 + 1]) << 8)) / 32_768
        }
    }

    public static func data(_ samples: some Sequence<Float>) -> Data {
        data(samples.lazy.map { Int16(max(-1, min(1, $0)) * 32_767) })
    }

    public static func data(_ samples: some Sequence<Int16>) -> Data {
        var data = Data()
        for sample in samples {
            let bits = UInt16(bitPattern: sample)
            data.append(UInt8(truncatingIfNeeded: bits))
            data.append(UInt8(truncatingIfNeeded: bits >> 8))
        }
        return data
    }
}
