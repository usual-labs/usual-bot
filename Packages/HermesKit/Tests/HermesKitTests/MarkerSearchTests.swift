import Foundation
import Testing

@testable import HermesKit

struct MarkerSearchTests {
    @Test func aMarkerIsFoundByteForByte() {
        #expect("Here it is: MEDIA:/tmp/a.ogg".hasBytes(of: "MEDIA:"))
        #expect("MEDIA:".hasBytes(of: "MEDIA:"))
        #expect(!"No media here".hasBytes(of: "MEDIA:"))
        #expect(!"MEDIA".hasBytes(of: "MEDIA:"))
        #expect(!"".hasBytes(of: "MEDIA:"))
        #expect("anything".hasBytes(of: ""))
    }

    @Test func wordsInOtherScriptsDontHideIt() {
        #expect("سلام 👋 MEDIA:/tmp/a.ogg".hasBytes(of: "MEDIA:"))
        #expect(!"سلام 👋 media".hasBytes(of: "MEDIA:"))
    }

    @Test func partOfATextAndTextFromObjectiveCAreSearchedToo() {
        let text = "one two MEDIA:three"
        #expect(text.dropFirst(4).hasBytes(of: "MEDIA:"))
        #expect(!text.prefix(8).hasBytes(of: "MEDIA:"))
        #expect((NSString(string: "é MEDIA:x") as String).hasBytes(of: "MEDIA:"))
    }
}
