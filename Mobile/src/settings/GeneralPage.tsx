/** Settings › General: the view, how the app looks and what chats show. */
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { watch } from '@/model/watch/watch'
import { Text } from '../chat/Words'
import { Group, PageScroll, Picker, Toggle } from '../kit/rows'
import { appearance, type Look, setAppearance } from '../phone/appearance'

export function GeneralPage() {
  const preferences = useChatPreferences()
  const [look, setLook] = useState<Look>(appearance)
  return (
    <PageScroll>
      <Group title="Appearance">
        <Picker
          label="Theme"
          value={look}
          options={[
            { value: 'system', label: 'Follow System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' }
          ]}
          onChange={(next) => {
            watch('look.chosen', { look: next })
            setAppearance(next)
            setLook(next)
          }}
        />
        <View style={styles.preview}>
          <Text text={'Here’s a reply with **bold text**, a [link](https://github.com/usual-labs/usual-bot), and `code`.'} />
        </View>
      </Group>
      <Group title="Chat">
        <Toggle label="Show posts from X" detail="A link to a post on X shows the post. This iPhone asks X for it, so X sees your address." isOn={preferences.showsXPosts} onChange={(isOn) => preferences.set('showsXPosts', isOn)} />
      </Group>
    </PageScroll>
  )
}

const styles = StyleSheet.create({ preview: { paddingHorizontal: 16, paddingVertical: 12 } })
