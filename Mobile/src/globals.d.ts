/** Vite writes the version in on the web; on the phone it's never set, and the logic copes. */
declare const __APP_VERSION__: string | undefined

// What Vite gives the web's own pages, whose words the phone takes (standIns.js).
declare module '*.css'
declare module '*?raw' {
  const text: string
  export default text
}
declare module '*.png' {
  const address: string
  export default address
}
interface ImportMeta {
  glob<T = unknown>(pattern: string, options?: object): Record<string, T>
}
