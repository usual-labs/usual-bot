import Foundation
import Testing

@testable import UsualUI

/// The call settings panel's rows follow the engine the call is on, with Engine last.
@MainActor @Suite
struct CallSettingsPanelTests {
    @Test func gatewayAndOnDeviceHaveTheSpeedSlider() {
        let gateway = CallSettingsPanel.rows(engine: .gateway)
        #expect(gateway.speed == .slider)
        #expect(gateway.engineLast)
        let onDevice = CallSettingsPanel.rows(engine: .onDevice)
        #expect(onDevice.speed == .slider)
        #expect(onDevice.engineLast)
    }

    @Test func gptLiveHasNoSliderAndSaysTheVoiceSetsItsOwnPace() {
        let live = CallSettingsPanel.rows(engine: .gptLive)
        #expect(live.speed == .ownPace)
        #expect(live.ownPaceLine == "This voice sets its own pace")
        #expect(live.engineLast)
    }

    @Test func unavailableKeepsOnDeviceRowsWithEngineLast() {
        let rows = CallSettingsPanel.rows(engine: .unavailable("GPT-Live can't start."))
        #expect(rows.speed == .slider)
        #expect(rows.showsVoiceMenu)
        #expect(rows.showsLanguageMenu)
        #expect(rows.engineLast)
        #expect(rows.note == nil)
    }

    @Test func engineIsTheLastControlInEveryBranch() {
        for engine: CallSettings.Engine in [.gateway, .gptLive, .onDevice, .unavailable("no")] {
            let rows = CallSettingsPanel.rows(engine: engine)
            #expect(rows.controls.last == .engine, "\(engine)")
        }
    }

    @Test func gatewayNoteIsTheNewWordingAndGptLiveNoteIsUnchanged() {
        #expect(
            CallSettingsPanel.rows(engine: .gateway).note
                == "Set the voice and language in Hermes. Its provider may charge you.")
        #expect(
            CallSettingsPanel.rows(engine: .gptLive).note
                == "Voice set on the gateway. OpenAI bills by the minute.")
        #expect(CallSettingsPanel.rows(engine: .onDevice).note == nil)
    }
}
