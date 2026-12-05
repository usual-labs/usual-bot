import Foundation

extension StringProtocol {
    /// Whether the text has `marker` in it, byte for byte.
    ///
    /// For the checks a transcript makes of every message on each update, such as whether a reply
    /// names a voice file or holds a widget. Foundation's `contains` compares as a reader would,
    /// which took 15 µs for a message of a page: with a few hundred messages built, most of what
    /// showing one more word of a reply cost. The markers are plain ASCII, where the bytes say
    /// the same.
    public func hasBytes(of marker: String) -> Bool {
        // `memmem` finds nothing of no length.
        guard !marker.isEmpty else { return true }
        let found = utf8.withContiguousStorageIfAvailable { text in
            marker.utf8.withContiguousStorageIfAvailable { marker in
                guard let needle = marker.baseAddress, let hay = text.baseAddress else { return false }
                return memmem(hay, text.count, needle, marker.count) != nil
            }
        }
        // Text bridged from Objective-C may have no bytes to lend.
        return (found ?? nil) ?? contains(marker)
    }
}
