Pod::Spec.new do |s|
  s.name           = 'NotificationAnswers'
  s.version        = '1.0.0'
  s.summary        = 'Answers typed on a notification, handed to the app’s code with no screen open.'
  s.author         = 'Usual'
  s.homepage       = 'https://github.com/usual-labs/usual-bot'
  s.license        = { type: 'Apache-2.0' }
  s.platforms      = { ios: '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'Expo'
  s.dependency 'ExpoModulesCore'
  s.dependency 'EXUpdates'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
