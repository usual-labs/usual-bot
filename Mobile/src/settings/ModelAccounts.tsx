/** The accounts Hermes signs in to at a provider's page. Hermes waits for the sign-in and keeps it; this phone only opens the page. */
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import type { ModelAccount, ModelSetup, SignIn } from '@/model/setup/modelSetup'
import { cancelSignIn, finishSignIn, signIn, signOut } from '@/model/setup/modelSetupChanges'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { RowButton, Said } from '../kit/more'
import { Busy, Group, Note, Row, TextRow } from '../kit/rows'
import { openSignInPage } from '../profile/signInPage'

export function Accounts({ setup, accounts, online }: { setup: ModelSetup; accounts: ModelAccount[]; online: boolean }) {
  return (
    <Group title="Accounts" footer="You sign in in the browser. Hermes keeps the sign-in.">
      {accounts.flatMap((account) => {
        const state = setup.signIns.get(account.id) ?? null
        return [<AccountRow key={account.id} setup={setup} account={account} state={state} online={online} />, ...progress(setup, account, state)]
      })}
    </Group>
  )
}

function AccountRow({ setup, account, state, online }: { setup: ModelSetup; account: ModelAccount; state: SignIn | null; online: boolean }) {
  const start = async () => {
    watch('account.sign_in', { flow: account.flow })
    await signIn(setup, account, openSignInPage(setup.isDemo))
    watch('account.sign_in_end', { how: setup.signIns.get(account.id)?.kind ?? 'settled' })
  }
  const leave = async () => {
    if (await confirm({ title: `Sign Hermes out of ${account.name}?`, message: 'Bots that use it stop replying until you sign in again.', action: 'Sign Out', destructive: true })) await signOut(setup, account)
  }
  const isWaiting = state !== null && state.kind !== 'failed'
  const button = isWaiting ? (
    <RowButton title="Cancel" label={`Cancel signing in to ${account.name}`} onPress={() => void cancelSignIn(setup, account)} />
  ) : account.isSignedIn && !state ? (
    account.canSignOut && <RowButton title="Sign Out…" label={`Sign out of ${account.name}`} tone="danger" disabled={!online} onPress={() => void leave()} />
  ) : (
    account.flow !== 'elsewhere' && <RowButton title={state ? 'Try Again' : 'Sign In'} label={`${state ? 'Try again' : 'Sign in'}: ${account.name}`} disabled={!online} onPress={() => void start()} />
  )
  const line = account.isSignedIn ? 'Signed in' : account.isFreeTrial ? 'Free trial' : account.flow === 'elsewhere' ? account.command : null
  return (
    <Row
      label={account.name}
      detail={
        (line || state?.kind === 'failed') && (
          <>
            {line && <Said>{line}</Said>}
            {state?.kind === 'failed' && <Said tone="danger">{state.message}</Said>}
          </>
        )
      }
      trailing={button || <></>}
    />
  )
}

/** Under an account while you sign in: a code to enter on its page, or a field for the one its page shows. */
function progress(setup: ModelSetup, account: ModelAccount, state: SignIn | null) {
  if (!state || state.kind === 'failed') return []
  if (state.kind === 'starting') return [<Busy key={`${account.id}.starting`} label="Starting…" />]
  const open = !setup.isDemo && <Row key={`${account.id}.open`} label="Open Page" tone="accent" onPress={() => openSignInPage(false)(state.page)} />
  if (state.kind === 'code') {
    return [
      <Note key={`${account.id}.note`} tone="ink">
        Enter this code on the page that opened:
      </Note>,
      <Row key={`${account.id}.code`} label={state.code} speech={`Code ${[...state.code].join(' ')}. Copy`} trailing={<Said>Copy</Said>} onPress={() => void Clipboard.setStringAsync(state.code)} />,
      open,
      <Busy key={`${account.id}.waiting`} label="Waiting for you to finish…" />
    ]
  }
  return [
    <Note key={`${account.id}.note`} tone="ink">
      Finish on the page that opened. If it shows a code, paste it here.
    </Note>,
    <PasteCode key={`${account.id}.paste`} send={(code) => void finishSignIn(setup, account, code)} />,
    open
  ]
}

function PasteCode({ send }: { send: (code: string) => void }) {
  const [code, setCode] = useState('')
  const submit = () => {
    if (code.trim() === '') return
    send(code)
    setCode('')
  }
  return <TextRow label="Code or page address" isHidden placeholder="Code or page address" value={code} onChangeText={setCode} onSubmitEditing={submit} returnKeyType="send" spellCheck={false} />
}
