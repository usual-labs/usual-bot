Pod::Spec.new do |s|
  s.name           = 'TrialWatch'
  s.version        = '1.0.0'
  s.summary        = 'Writes down what the app and the phone do, in a file on the phone.'
  s.author         = 'Usual'
  s.homepage       = 'https://github.com/usual-labs/usual-bot'
  s.license        = { type: 'Apache-2.0' }
  s.platforms      = { ios: '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.frameworks = 'MetricKit', 'Network'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
