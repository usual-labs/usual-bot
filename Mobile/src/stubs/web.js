// What a web page is drawn with, for the files that have words or choices beside it (standIns.js).
// Loading one of these is fine; drawing it here is a mistake, and says so.
const notHere = (name) =>
  new Proxy(
    function WebOnly() {
      throw new Error(`${name} is the web's. The phone draws its own.`)
    },
    { get: (target, key) => (key === 'prototype' || typeof key === 'symbol' || key in target ? target[key] : notHere(`${name}.${key}`)) }
  )
module.exports = new Proxy({ __esModule: true }, { get: (target, name) => (name in target || typeof name !== 'string' ? target[name] : notHere(name)) })
