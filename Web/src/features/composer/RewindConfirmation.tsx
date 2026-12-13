/**
 * Port of `rewindConfirmation` in UsualUI/Thread/RewindConfirmation.swift: asks before an edit or
 * Try Again that removes more than the last exchange, or what the Bot acted on. An alert rather than
 * a menu-sized dialog: it has a lot to say. The chat's `ComposerState` holds the question, so the
 * conversation's Try Again and the box's edit ask the same way.
 */
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import type { ComposerState } from '@/features/composer/composerState'
import { rewindCancelLabel, rewindConfirmLabel, rewindMessage, rewindTitle } from '@/features/composer/rewind'
import type { ChatThread } from '@/model/chat/ChatThread'

export function RewindConfirmation({ composer, thread, agentName }: { composer: ComposerState; thread: ChatThread; agentName: string }) {
  const asked = composer.rewind
  return (
    <AlertDialog open={asked !== null} onOpenChange={(open) => !open && composer.cancelRewind()}>
      <AlertDialogContent className="bg-floating shadow-float">
        {asked && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{rewindTitle(asked)}</AlertDialogTitle>
              <AlertDialogDescription className="whitespace-pre-line">{rewindMessage(asked, agentName)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{rewindCancelLabel(asked)}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => composer.confirmRewind(thread)}>
                {rewindConfirmLabel(asked)}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
