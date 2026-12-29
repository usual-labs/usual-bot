// With every test file running at once, a screen that takes a moment on its own takes seconds.
require('@testing-library/react-native').configure({ asyncUtilTimeout: 5_000 })
