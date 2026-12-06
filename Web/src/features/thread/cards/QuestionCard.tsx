/**
 * Port of UsualUI/Thread/QuestionCard.swift: the Bot's questions, answered in the chat. Pick a
 * suggestion or type your own answer.
 *
 * One question with one answer takes Grok's lighter card: a choice answers at once, ✕ skips, and
 * the message box below answers in your own words. Anything more keeps a form with Send.
 */
import { MessageCircleQuestion, X } from 'lucide-react'
import { useId, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { Textarea } from '@/components/ui/textarea'
import type { ClarifyPrompt, ClarifyQuestion } from '@/model/chat/prompts'
import { cn } from '@/lib/utils'
import { CardActions, CardButton, CardSurface } from '@/features/thread/cards/Card'

type Answers = Record<string, string[]>

/** Typed text replaces a single choice and adds to multiple ones. */
export function questionAnswers(prompt: ClarifyPrompt, picked: Answers, typed: Record<string, string>): Answers {
  const result: Answers = {}
  for (const question of prompt.questions) {
    const own = (typed[question.id] ?? '').trim()
    const chosen = picked[question.id] ?? []
    result[question.id] = own === '' ? chosen : question.allowsMultiple ? [...chosen, own] : [own]
  }
  return result
}

/** Every question has an answer. */
export function isComplete(prompt: ClarifyPrompt, answers: Answers): boolean {
  return prompt.questions.every((question) => (answers[question.id] ?? []).length > 0)
}

/** A, B, C… for a choice. Past Z, the number. */
function letter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1)
}

export function QuestionCard({
  prompt,
  agentName,
  answersFromBox,
  onAnswer,
  onSkip
}: {
  prompt: ClarifyPrompt
  agentName: string
  /** The message box answers this question, so the card needs no field or Send. */
  answersFromBox: boolean
  onAnswer: (answers: Answers) => void
  onSkip: () => void
}) {
  const [picked, setPicked] = useState<Answers>({})
  const [typed, setTyped] = useState<Record<string, string>>({})
  const question = prompt.questions[0]

  if (answersFromBox && question) {
    return (
      <div className="flex flex-col gap-2">
        <CardSurface label={`${agentName} has a question`}>
          <div className="flex items-start gap-3">
            <QuestionTitle question={question} />
            <IconButton label="Skip the question" tip="Skip" icon={X} look="plain" size={28} className="ml-auto" onClick={onSkip} />
          </div>
          {question.choices.map((choice, index) => (
            <Choice key={choice} index={index} choice={choice} picked={false} onClick={() => onAnswer({ [question.id]: [choice] })} />
          ))}
        </CardSurface>
        <p className="pl-4 text-[12.5px] text-secondary-ink">Or answer in the chat below</p>
      </div>
    )
  }

  const toggle = (choice: string, item: ClarifyQuestion) => {
    const current = picked[item.id] ?? []
    let next: string[]
    if (current.includes(choice)) next = current.filter((value) => value !== choice)
    else {
      next = item.allowsMultiple ? [...current, choice] : [choice]
      if (!item.allowsMultiple) setTyped((value) => ({ ...value, [item.id]: '' }))
    }
    setPicked((value) => ({ ...value, [item.id]: next }))
  }
  const answers = questionAnswers(prompt, picked, typed)

  return (
    <CardSurface label={prompt.questions.length === 1 ? `${agentName} has a question` : `${agentName} has some questions`}>
      <div className="flex flex-col gap-4">
        {prompt.questions.map((item) => (
          <QuestionForm
            key={item.id}
            question={item}
            picked={picked[item.id] ?? []}
            typed={typed[item.id] ?? ''}
            onToggle={(choice) => toggle(choice, item)}
            onType={(text) => setTyped((value) => ({ ...value, [item.id]: text }))}
          />
        ))}
      </div>
      <CardActions>
        <CardButton onClick={onSkip}>Skip</CardButton>
        <CardButton prominent disabled={!isComplete(prompt, answers)} onClick={() => onAnswer(answers)}>
          Send
        </CardButton>
      </CardActions>
    </CardSurface>
  )
}

function QuestionTitle({ question }: { question: ClarifyQuestion }) {
  return (
    <h3 className="message-text flex min-w-0 items-start gap-2 font-semibold text-ink">
      <MessageCircleQuestion className="mt-1 size-4 shrink-0 text-needs-you-ink" aria-hidden="true" />
      <span className="min-w-0">{question.text}</span>
    </h3>
  )
}

function QuestionForm({ question, picked, typed, onToggle, onType }: { question: ClarifyQuestion; picked: string[]; typed: string; onToggle: (choice: string) => void; onType: (text: string) => void }) {
  const field = useId()
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="contents">
        <QuestionTitle question={question} />
      </legend>
      {question.choices.map((choice, index) => (
        <Choice key={choice} index={index} choice={choice} picked={picked.includes(choice)} multiple={question.allowsMultiple} onClick={() => onToggle(choice)} />
      ))}
      <label htmlFor={field} className="sr-only">
        {question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'}
      </label>
      <Textarea
        id={field}
        rows={1}
        value={typed}
        placeholder={question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'}
        className="max-h-28 min-h-9 resize-none bg-pane text-[14px]"
        onChange={(event) => onType(event.target.value)}
      />
    </fieldset>
  )
}

/** A full-width bordered button per choice, its letter leading, as a list of options. Round, as a list marker: typing a letter mustn't answer. */
function Choice({ index, choice, picked, multiple = false, onClick }: { index: number; choice: string; picked: boolean; multiple?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role={multiple ? 'checkbox' : undefined}
      aria-checked={multiple ? picked : undefined}
      aria-pressed={multiple ? undefined : picked}
      onClick={onClick}
      className={cn(
        'message-text flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] border border-border bg-pane px-3 py-2 text-left text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50',
        picked && 'border-ink'
      )}
    >
      <span
        aria-hidden="true"
        className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-[12px] font-semibold', picked ? 'border-primary bg-primary text-primary-foreground' : 'bg-pane text-secondary-ink')}
      >
        {letter(index)}
      </span>
      <span className="min-w-0">{choice}</span>
    </button>
  )
}
