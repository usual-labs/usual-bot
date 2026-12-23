import Foundation
import HermesKit
import os

/// The microphone's PCM on its way to a turn: the last moment before you started is kept, so a
/// turn begins with your first word, not after it. Fed on the audio thread.
final class TurnTap: Sendable {
    private struct State {
        var preroll = Data()
        var turn: TranscriptionStream?
        var recorded = Data()
    }

    /// Half a second of 16 kHz 16-bit audio.
    private static let prerollBytes = 16_000
    private let state = OSAllocatedUnfairLock(initialState: State())

    func add(_ pcm: Data) {
        let turn = state.withLock { state -> TranscriptionStream? in
            if state.turn != nil {
                state.recorded.append(pcm)
            } else {
                state.preroll.append(pcm)
                if state.preroll.count > Self.prerollBytes {
                    state.preroll.removeFirst(state.preroll.count - Self.prerollBytes)
                }
            }
            return state.turn
        }
        turn?.push(pcm)
    }

    /// Starts sending to `turn`, with what came just before.
    func begin(_ turn: TranscriptionStream) {
        let preroll = state.withLock { state -> Data in
            state.turn = turn
            state.recorded = state.preroll
            state.preroll = Data()
            return state.recorded
        }
        turn.push(preroll)
    }

    /// Stops sending, and gives the turn's audio.
    @discardableResult
    func end() -> Data {
        state.withLock { state in
            state.turn = nil
            defer { state.recorded = Data() }
            return state.recorded
        }
    }

    /// 16 kHz mono 16-bit PCM in a WAV file, for uploading a turn.
    static func wav(_ pcm: Data) -> Data {
        func le<T: FixedWidthInteger>(_ value: T) -> Data { withUnsafeBytes(of: value.littleEndian) { Data($0) } }
        var data = Data("RIFF".utf8)
        data += le(UInt32(36 + pcm.count))
        data += Data("WAVEfmt ".utf8)
        data += le(UInt32(16)) + le(UInt16(1)) + le(UInt16(1)) + le(UInt32(16_000)) + le(UInt32(32_000))
        data += le(UInt16(2)) + le(UInt16(16))
        data += Data("data".utf8) + le(UInt32(pcm.count))
        return data + pcm
    }
}
