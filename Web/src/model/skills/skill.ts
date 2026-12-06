/** Port of HermesKit/Skills/SkillList.swift's `Skill`. */

/** A skill a Bot can load: from the hub, bundled with Hermes, mounted from elsewhere, or one the Bot wrote itself. */
export interface Skill {
  name: string
  description: string
  category?: string
  enabled: boolean
  /** How often the Bot has used it lately. */
  usage?: number
  /** `hub`, `bundled`, `external` or `agent`. */
  provenance?: string
}

/** One row of `/api/skills`; `null` without a name. */
export function parseSkill(value: unknown): Skill | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.name !== 'string') return null
  return {
    name: row.name,
    description: typeof row.description === 'string' ? row.description : '',
    category: typeof row.category === 'string' ? row.category : undefined,
    enabled: row.enabled !== false,
    usage: typeof row.usage === 'number' ? row.usage : undefined,
    provenance: typeof row.provenance === 'string' ? row.provenance : undefined
  }
}

export function parseSkills(body: unknown): Skill[] {
  if (!Array.isArray(body)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
  return body.map(parseSkill).filter((skill): skill is Skill => skill !== null)
}

/** Most used first, then by name. */
export function skillOrder(a: Skill, b: Skill): number {
  const usage = (b.usage ?? 0) - (a.usage ?? 0)
  if (usage !== 0) return usage
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

/** Where the skill came from, in words. */
export function skillOrigin(skill: Skill): string {
  switch (skill.provenance) {
    case 'hub':
      return 'Installed from the skills hub'
    case 'bundled':
      return 'Comes with Hermes'
    case 'external':
      return 'From a shared skills folder'
    default:
      return 'Written for this Bot'
  }
}
