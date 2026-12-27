/**
 * Port of UsualUI/Thread/XPostCard.swift and LinkPreviews.swift: under a reply, a card for each post
 * on X it links to: who wrote it, its words, its first picture, and its replies and likes. Until X
 * answers it's a small card with the post's address; where X won't say (a deleted or private post,
 * or X changed what it answers) there's no card, and the link shows only in the reply's words.
 * Settings › General turns them off.
 */
import { BadgeCheck, Heart, MessageCircle, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '@/api'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useMediaSource } from '@/features/thread/mediaSource'
import { replyLinks } from '@/features/thread/replyLinks'
import { demoXPost, type XPost, xPostByline, xPostId, type XPostMedia, xPostSpoken, XPostStore } from '@/model/chat/xPost'

const posts = new XPostStore(api.xPost)
/** More would bury the reply under its links. */
const limit = 3

/** The posts on X a reply links to, each once. */
export function xPostsIn(markdown: string): { url: string; id: string }[] {
  const found = new Map<string, string>()
  for (const url of replyLinks(markdown)) {
    const id = xPostId(url)
    if (id !== null && !found.has(id)) found.set(id, url)
  }
  return [...found].slice(0, limit).map(([id, url]) => ({ url, id }))
}

export function XPostCards({ text }: { text: string }) {
  const { showsXPosts } = useChatPreferences()
  // Most replies link to none: the quick look first.
  if (!showsXPosts || !/(?:twitter|x)\.com\//i.test(text)) return null
  const found = xPostsIn(text)
  if (found.length === 0) return null
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1.5">
      {found.map((post) => (
        <XPostCard key={post.id} url={post.url} id={post.id} />
      ))}
    </div>
  )
}

/** One of X's pictures, through our server: the page loads nothing from other sites. */
const throughServer = (url: string) => `/api/x/pictures?url=${encodeURIComponent(url)}`

function XPostCard({ url, id }: { url: string; id: string }) {
  const media = useMediaSource()
  const isDemo = media?.isDemo ?? false
  const online = media?.isOnline ?? true
  const [now] = useState(() => Date.now())
  const [answer, setAnswer] = useState<{ post: XPost | null; failed: boolean }>(() => ({ post: isDemo ? demoXPost(id, now) : posts.kept(id), failed: false }))
  const { post, failed } = answer
  useEffect(() => {
    if (post || isDemo) return
    let current = true
    void posts.post(id).then((found) => {
      // Offline it keeps waiting, so it's asked again when the connection comes back.
      if (current) setAnswer({ post: found, failed: found === null && online })
    })
    return () => {
      current = false
    }
  }, [id, isDemo, online, post])

  if (!post) return failed || isDemo ? null : <WaitingCard url={url} />
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={xPostSpoken(post, now)}
      aria-description="Opens the post on X"
      className="flex w-full max-w-[420px] flex-col gap-2.5 rounded-[16px] border border-border bg-code-fill p-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="flex items-start gap-2.5">
        <Avatar post={post} />
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="flex min-w-0 items-center gap-1 text-[14px] font-semibold text-ink">
            <span className="truncate">{post.author.name}</span>
            {post.author.isVerified && <BadgeCheck className="size-4 shrink-0 fill-[#1d9bf0] text-code-fill" />}
          </span>
          <span className="truncate text-[12.5px] text-secondary-ink">{xPostByline(post, now)}</span>
        </span>
        <XMark />
      </span>
      {post.text !== '' && <span className="line-clamp-12 text-[14.5px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{post.text}</span>}
      {post.media.length > 0 && <PostPicture media={post.media[0]} more={post.media.length - 1} />}
      {(post.replies !== null || post.likes !== null) && (
        <span className="flex gap-[18px] text-[12.5px] text-secondary-ink">
          {post.replies !== null && <Count value={post.replies} icon={MessageCircle} />}
          {post.likes !== null && <Count value={post.likes} icon={Heart} />}
        </span>
      )}
    </a>
  )
}

const compact = new Intl.NumberFormat(undefined, { notation: 'compact' })

function Count({ value, icon: Icon }: { value: number; icon: typeof Heart }) {
  return (
    <span className="flex items-center gap-1 tabular-nums">
      <Icon className="size-3.5" />
      {compact.format(value)}
    </span>
  )
}

/** X's letter, drawn as text: the app carries no X artwork. */
function XMark() {
  return (
    <span aria-hidden="true" className="text-[15px] font-semibold text-secondary-ink">
      𝕏
    </span>
  )
}

/** The author's picture, over their initial while it loads or where there's none. */
function Avatar({ post }: { post: XPost }) {
  const [failed, setFailed] = useState(false)
  return (
    <span aria-hidden="true" className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-selection text-[16px] font-semibold text-secondary-ink">
      {(Array.from(post.author.name)[0] ?? '').toUpperCase()}
      {post.author.picture && !failed && <img src={throughServer(post.author.picture)} alt="" onError={() => setFailed(true)} className="absolute inset-0 size-full object-cover" />}
    </span>
  )
}

/** The post's first picture, or a video's still with a play mark, in its own shape within limits. */
function PostPicture({ media, more }: { media: XPostMedia; more: number }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  const ratio = media.width > 0 && media.height > 0 ? media.width / media.height : 16 / 9
  return (
    <span aria-hidden="true" className="relative block w-full overflow-hidden rounded-[12px] border border-border bg-selection" style={{ aspectRatio: Math.min(Math.max(ratio, 0.8), 2) }}>
      <img src={throughServer(media.url)} alt="" onError={() => setFailed(true)} className="absolute inset-0 size-full object-cover" />
      {media.isVideo && (
        <span className="absolute top-1/2 left-1/2 grid size-[46px] -translate-1/2 place-items-center rounded-full bg-black/55 text-white">
          <Play className="size-[18px] fill-current" />
        </span>
      )}
      {more > 0 && <span className="absolute right-2 bottom-2 rounded-full bg-black/55 px-2 py-[3px] text-[12px] font-semibold text-white">+{more}</span>}
    </span>
  )
}

/** The post's address until X answers. */
function WaitingCard({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Post on X"
      aria-description="Opens the post on X"
      className="flex w-full max-w-[380px] items-center gap-2.5 rounded-[12px] border border-border bg-code-fill p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-border/50">
        <XMark />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-medium text-ink">Post on X</span>
        <span className="truncate text-[11.5px] text-secondary-ink">{url}</span>
      </span>
    </a>
  )
}
