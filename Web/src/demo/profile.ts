/**
 * The demo's Bot profiles, as Demo.swift's `showWorkDemo` fills them: Ops and Atlas have routines
 * with past runs, every Work Bot has the same four skills (one off), apps answered in memory and
 * the Nous Portal's hosted apps; Settings › Usage has 90 days of made-up numbers, and an Anthropic
 * login near its weekly limit warns in rooms.
 */
import { profileOf } from '@/model/contact'
import { ConnectorList } from '@/model/apps/ConnectorList'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import type { Skill } from '@/model/skills/skill'
import { SkillList } from '@/model/skills/SkillList'
import { PlanLimitOverview } from '@/model/usage/PlanLimitOverview'
import { UsageOverview } from '@/model/usage/UsageOverview'
import { demoAppList, demoConnectors } from '@/demo/profileApps'
import { demoRoutineList } from '@/demo/profileRoutines'
import { demoProviders, demoUsageReport } from '@/demo/profileUsage'
import { registerDemo } from '@/demo/registry'

export const demoSkills: Skill[] = [
  { name: 'web-research', description: 'Search the web and summarise sources with links', category: 'research', enabled: true, usage: 41, provenance: 'bundled' },
  { name: 'release-notes', description: 'Draft release notes from merged pull requests', category: 'writing', enabled: true, usage: 12, provenance: 'agent' },
  { name: 'postgres-migrations', description: 'Write and check safe database migrations', category: 'engineering', enabled: true, usage: 7, provenance: 'hub' },
  { name: 'linkedin-post', description: 'Turn notes into a LinkedIn post in the house style', category: 'writing', enabled: false, usage: 0, provenance: 'agent' }
]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

registerDemo((model, { scene, now }) => {
  const features = profileFeatures(model)
  const skills = scene === 'work' ? demoSkills : []
  features.demo = {
    routines: (profile) => demoRoutineList(profile, now, skills),
    skills: (profile) => {
      const list = new SkillList(profile, () => null)
      list.showDemo(skills)
      return list
    },
    apps: (profile) => demoAppList(profile),
    connectors: (profile) => {
      const list = new ConnectorList(profile, () => null)
      list.showDemo(demoConnectors.map((connector) => ({ ...connector })))
      return list
    }
  }
  const agents = () => model.contacts.filter((contact) => contact.kind === 'agent')
  features.usage = new UsageOverview(
    agents,
    async (profile, days) => {
      // A gateway takes a moment, so Loading shows.
      await sleep(350)
      return demoUsageReport(profile, days, now)
    },
    () => now
  )
  const plan = { provider: demoProviders(now)[0]!, model: 'claude-sonnet-5-5' }
  features.planLimits = new PlanLimitOverview(agents, async () => plan, () => now)
  features.planLimits.showDemo(new Map(agents().map((agent) => [profileOf(agent), plan])))
})
