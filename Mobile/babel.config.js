// Class fields as Vite builds them for the page: the logic in Web/src uses `declare` on some.
// Metro also reads this without naming a file, which a pattern here can't take and a function can.
const typescript = (ending, isTSX) => ({
  test: (file) => Boolean(file?.endsWith(ending)),
  plugins: [['@babel/plugin-transform-typescript', { allowDeclareFields: true, isTSX }]]
})

module.exports = (api) => {
  const testing = api.env('test')
  return {
    presets: ['babel-preset-expo'],
    // Jest can't load a file while running unless it's asked for the plain way.
    plugins: testing ? ['@babel/plugin-transform-dynamic-import'] : [],
    overrides: [typescript('.ts', false), typescript('.tsx', true)]
  }
}
