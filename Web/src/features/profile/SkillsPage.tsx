/** Port of UsualUI/Profile/SkillsView.swift: the Bot's skills, most used first, each with a switch. Type `/` in the chat to use one. */
import { useEffect } from 'react'
import { useModel } from '@/model/observable'
import { skillOrigin } from '@/model/skills/skill'
import type { SkillList } from '@/model/skills/SkillList'
import { ProfileFailure, ProfileForm, ProfileLoading, ProfileNote, ProfileRow, ProfileSection, RowSwitch } from '@/features/profile/ProfileParts'

export function SkillsPage({ list: shared, agentName, online }: { list: SkillList; agentName: string; online: boolean }) {
  const list = useModel(shared)
  useEffect(() => {
    if (online) void list.refresh()
  }, [list, online])
  return (
    <ProfileForm>
      <ProfileSection footer={`Type / in the chat to use a skill. ${agentName} also picks them up on its own when they fit.`}>
        {list.phase === 'loading' && <ProfileLoading label="Loading skills" />}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && (
          <>
            {list.skills.length === 0 && <ProfileNote>No skills yet.</ProfileNote>}
            {list.skills.map((skill) => (
              <ProfileRow key={skill.name}>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5" title={skillOrigin(skill)}>
                  <span className="truncate">{skill.name}</span>
                  {skill.description && <span className="line-clamp-2 text-[12.5px] text-secondary-ink">{skill.description}</span>}
                </div>
                <RowSwitch label={skill.name} checked={skill.enabled} onChange={(on) => list.setEnabled(on, skill)} />
              </ProfileRow>
            ))}
            {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
          </>
        )}
      </ProfileSection>
    </ProfileForm>
  )
}
