Pod::Spec.new do |s|
  s.name           = 'BuiltInTailnet'
  s.version        = '1.0.0'
  s.summary        = 'The app’s own Tailscale device, and requests and sockets through it.'
  s.author         = 'Usual'
  s.homepage       = 'https://github.com/usual-labs/usual-bot'
  s.license        = { type: 'Apache-2.0' }
  s.platforms      = { ios: '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.vendored_frameworks = 'TailscaleKit.xcframework'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
