import { useEffect, useState } from 'react'
import { BarkIcon } from '@/components/icons/BarkIcon'
import {
  BARK_SESSION_LOADING_COMMENTS,
  BARK_SESSION_LOADING_COMMENT_ROTATION_MS,
  nextBarkSessionLoadingCommentIndex,
} from '@/components/bark/bark-session-loading-comments'
import {
  BARK_SESSION_LOADING_SPIN_DURATION_CLASS,
  barkSessionStatusClassName,
} from '@/components/bark/bark-session-status-layout'
import { DesignCardDescription } from '@/components/design/DesignCard'

function initialCommentIndex(): number {
  return Math.floor(Math.random() * BARK_SESSION_LOADING_COMMENTS.length)
}

export function BarkSessionLoading({
  embedded = false,
  heading,
}: {
  embedded?: boolean
  /** Replaces “Establishing Bark session” and hides the rotating comments. */
  heading?: string
}) {
  const [commentIndex, setCommentIndex] = useState(initialCommentIndex)
  const statusHeading = heading ?? 'Establishing Bark session'

  useEffect(() => {
    if (heading != null) return
    const rotationTimer = setInterval(() => {
      setCommentIndex((currentIndex) =>
        nextBarkSessionLoadingCommentIndex(
          currentIndex,
          BARK_SESSION_LOADING_COMMENTS.length,
        ),
      )
    }, BARK_SESSION_LOADING_COMMENT_ROTATION_MS)
    return () => clearInterval(rotationTimer)
  }, [heading])

  return (
    <div className={barkSessionStatusClassName(embedded)} data-testid="bark-session-loading">
      <BarkIcon
        className={`size-24 animate-spin ${BARK_SESSION_LOADING_SPIN_DURATION_CLASS}`}
      />
      <h1 className="design-type-screen-heading">{statusHeading}</h1>
      {heading == null ? (
        <DesignCardDescription className="max-w-xl" data-testid="bark-session-loading-comment">
          {BARK_SESSION_LOADING_COMMENTS[commentIndex]}
        </DesignCardDescription>
      ) : null}
    </div>
  )
}
