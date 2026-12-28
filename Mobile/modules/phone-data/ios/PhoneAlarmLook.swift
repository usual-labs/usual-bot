import AlarmKit

/// What an alarm or timer a Bot set carries to the Lock Screen. The widgets' target has a copy of this
/// file (`plugins/native.js`): iOS matches the two by name.
nonisolated struct PhoneAlarmLook: AlarmMetadata {
  let label: String
  let isTimer: Bool
}
