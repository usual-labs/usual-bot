Pod::Spec.new do |s|
  s.name           = 'TinyEars'
  s.version        = '1.0.0'
  s.summary        = 'Telegram’s TinyASR, which writes down what you say on the phone.'
  s.author         = 'Usual'
  s.homepage       = 'https://github.com/usual-labs/usual-bot'
  s.license        = { type: 'Apache-2.0' }
  s.platforms      = { ios: '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # Made by scripts/tinyasr.sh.
  s.vendored_frameworks = 'TinyASR.xcframework'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
