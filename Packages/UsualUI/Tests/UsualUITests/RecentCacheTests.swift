import Testing

@testable import UsualUI

struct RecentCacheTests {
    @Test func aFullCacheKeepsWhatWasUsedLately() {
        var cache = RecentCache<Int, String>(limit: 2)
        cache.keep("one", for: 1)
        cache.keep("two", for: 2)
        cache.keep("three", for: 3)
        // Read again lately: it outlives one that wasn't.
        #expect(cache.value(1) == "one")
        cache.keep("four", for: 4)
        #expect(cache.value(2) == nil)
        #expect(cache.value(1) == "one")
        #expect(cache.value(4) == "four")
    }
}
