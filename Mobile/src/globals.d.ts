/** Vite writes these in on the web; on the phone `phone/globals.ts` sets them. Tests have none, and the logic copes. */
declare const __APP_VERSION__: string | undefined
declare const __PLUGIN_VERSION__: string | undefined
declare const __PLUGIN_REF__: string | undefined
declare const __GUIDES_BRANCH__: string | undefined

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
