import type { LicenceList } from '../Web/shared/licences.ts'

interface Part {
  name: string
  licence: string
  texts: string[]
}
export function packagesIn(files: string[]): string[]
export function partsAt(folders: string[], options?: { deep?: boolean }): Part[]
export function partInFile(file: string): Part
export function licencesOf(parts: Part[]): LicenceList
export function hermesClient(): Part
export function withParts(list: LicenceList, parts: Part[]): LicenceList
export function folderOf(name: string, from: string): string
