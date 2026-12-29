Pod::Spec.new do |s|
  s.name           = 'PhoneData'
  s.version        = '1.0.0'
  s.summary        = 'This iPhone’s calendar, reminders, contacts, location, Health and alarms, for a Bot you let use them.'
  s.author         = 'Usual'
  s.homepage       = 'https://github.com/usual-labs/usual-bot'
  s.license        = { type: 'Apache-2.0' }
  s.platforms      = { ios: '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'Expo'
  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
