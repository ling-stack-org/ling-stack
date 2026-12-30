Pod::Spec.new do |s|
  s.name           = 'LingDeviceTcp'
  s.version        = '0.0.1'
  s.summary        = 'Bounded TCP transport for Ling Mobile device sessions.'
  s.description    = 'Expo local module for authorized device TCP connections with explicit timeouts and handle fencing.'
  s.license        = { :type => 'MIT' }
  s.author         = { 'Ling Stack' => 'dev@localhost' }
  s.homepage       = 'https://github.com/earendil-works/ling-stack'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Network', 'Security'
  s.source_files = '**/*.{h,m,mm,swift}'
end
