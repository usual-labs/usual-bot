#if os(macOS)
    import Testing

    /// One test at a time with a Find bar opening in a window, or with a text field that must
    /// keep the keyboard across awaits. A Find bar asks for the keyboard as it appears
    /// (`@FocusState`), and SwiftUI then takes it from a field in any other of the run's windows,
    /// none of them key: Find's own, or the message box. A test of what keys do there then
    /// types into nothing, or waits for its field for good. Give such a test, or its suite,
    /// `.focusTurn`.
    @MainActor enum FocusTurn {
        private static var taken = false
        private static var waiting: [CheckedContinuation<Void, Never>] = []

        static func take() async {
            guard taken else {
                taken = true
                return
            }
            await withCheckedContinuation { waiting.append($0) }
        }

        /// To the next test waiting, which then holds it.
        static func give() {
            if waiting.isEmpty { taken = false } else { waiting.removeFirst().resume() }
        }
    }

    /// Runs each test it's given to, or each of a suite's, in `FocusTurn`.
    struct FocusTurnTrait: TestTrait, SuiteTrait, TestScoping {
        var isRecursive: Bool { true }

        func provideScope(
            for test: Test, testCase: Test.Case?, performing function: @Sendable () async throws -> Void
        ) async throws {
            guard !test.isSuite else { return try await function() }
            await FocusTurn.take()
            do {
                try await function()
            } catch {
                await FocusTurn.give()
                throw error
            }
            await FocusTurn.give()
        }
    }

    extension Trait where Self == FocusTurnTrait {
        static var focusTurn: Self { Self() }
    }
#endif
