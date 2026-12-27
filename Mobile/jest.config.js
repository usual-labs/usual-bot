const { webParts } = require('./standIns')

const web = '<rootDir>/../Web'

// Draws the phone's own screens, on the web client's real logic, without a phone (test/).
module.exports = {
  preset: 'jest-expo/ios',
  roots: ['<rootDir>/test'],
  setupFiles: ['<rootDir>/node_modules/react-native-gesture-handler/jestSetup.js', '<rootDir>/test/setup.js'],
  setupFilesAfterEnv: ['<rootDir>/test/waits.js'],
  testTimeout: 30_000,
  resolver: '<rootDir>/test/resolver.js',
  // The same places metro.config.js says. The phone's own files are the resolver's to give.
  moduleNameMapper: {
    '\\.worklet\\.js\\?': '<rootDir>/src/stubs/lucide.js',
    '^@vendor/hermes/(.*)$': `${web}/vendor/hermes/$1`,
    '^@shared/(.*)$': `${web}/shared/$1`,
    '^@server/(.*)$': `${web}/server/$1`,
    '^@artwork/(.*)$': '<rootDir>/../Packages/UsualUI/Sources/UsualUI/Resources/$1',
    [webParts]: '<rootDir>/src/stubs/web.js',
    '^@/(?!api$|lib/desktop$|lib/page$|lib/idle$|components/announce$)(.*)$': `${web}/src/$1`,
    '^react$': '<rootDir>/node_modules/react',
    '^react/(.*)$': '<rootDir>/node_modules/react/$1',
    '^@babel/runtime/(.*)$': '<rootDir>/node_modules/@babel/runtime/$1'
  },
  transformIgnorePatterns: ['/node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@react-navigation/.*|@legendapp/.*|standardwebhooks))']
}
