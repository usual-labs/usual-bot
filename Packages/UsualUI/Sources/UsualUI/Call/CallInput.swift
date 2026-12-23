import AVFoundation

#if os(macOS)
    import CoreAudio
#endif

/// What kind of microphone a call hears, for the trace: never the device's name.
enum CallInput {
    /// `built-in`, `bluetooth`, `usb`, `wired`, `other` or `none`.
    static var kind: String {
        #if os(macOS)
            var device = AudioObjectID(kAudioObjectUnknown)
            var size = UInt32(MemoryLayout<AudioObjectID>.size)
            var address = AudioObjectPropertyAddress(
                mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal,
                mElement: kAudioObjectPropertyElementMain)
            guard
                AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device)
                    == noErr, device != kAudioObjectUnknown
            else { return "none" }
            var transport: UInt32 = 0
            size = UInt32(MemoryLayout<UInt32>.size)
            address.mSelector = kAudioDevicePropertyTransportType
            guard AudioObjectGetPropertyData(device, &address, 0, nil, &size, &transport) == noErr else {
                return "other"
            }
            switch transport {
            case kAudioDeviceTransportTypeBuiltIn: return "built-in"
            case kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE: return "bluetooth"
            case kAudioDeviceTransportTypeUSB: return "usb"
            case kAudioDeviceTransportTypeThunderbolt, kAudioDeviceTransportTypePCI, kAudioDeviceTransportTypeFireWire:
                return "wired"
            default: return "other"
            }
        #else
            switch AVAudioSession.sharedInstance().currentRoute.inputs.first?.portType {
            case .builtInMic?: return "built-in"
            case .bluetoothHFP?, .bluetoothLE?: return "bluetooth"
            case .usbAudio?: return "usb"
            case .headsetMic?, .lineIn?, .carAudio?: return "wired"
            case nil: return "none"
            default: return "other"
            }
        #endif
    }
}
