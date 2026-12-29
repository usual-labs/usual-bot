/** What an app credits: every package whose code is in it (scripts/licences.mjs makes the list as the app is built). */
export interface LicenceList {
  parts: LicencePart[]
  /** Each once, though many packages have the same. */
  texts: string[]
}

export interface LicencePart {
  name: string
  licence: string
  /** Places in the list's `texts`. None when the package brings no license file, only its license's name. */
  texts: number[]
}
