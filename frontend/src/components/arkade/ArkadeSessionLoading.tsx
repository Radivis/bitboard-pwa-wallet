import { useEffect, useState } from 'react'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import {
  ARKADE_SESSION_LOADING_COMMENTS,
  ARKADE_SESSION_LOADING_COMMENT_ROTATION_MS,
  nextArkadeSessionLoadingCommentIndex,
} from '@/components/arkade/arkade-session-loading-comments'
import {
  ARKADE_SESSION_LOADING_SPIN_DURATION_CLASS,
  arkadeSessionStatusClassName,
} from '@/components/arkade/arkade-session-status-layout'
import { DesignCardDescription } from '@/components/design/DesignCard'

function initialCommentIndex(): number {
  return Math.floor(Math.random() * ARKADE_SESSION_LOADING_COMMENTS.length)
}

export function ArkadeSessionLoading({
  embedded = false,
  heading,
}: {
  embedded?: boolean
  /** Replaces “Establishing Arkade session” and hides the rotating comments. */
  heading?: string
}) {
  const [commentIndex, setCommentIndex] = useState(initialCommentIndex)
  const statusHeading = heading ?? 'Establishing Arkade session'

  useEffect(() => {
    if (heading != null) return
    const rotationTimer = setInterval(() => {
      setCommentIndex((currentIndex) =>
        nextArkadeSessionLoadingCommentIndex(
          currentIndex,
          ARKADE_SESSION_LOADING_COMMENTS.length,
        ),
      )
    }, ARKADE_SESSION_LOADING_COMMENT_ROTATION_MS)
    return () => clearInterval(rotationTimer)
  }, [heading])

  return (
    <div className={arkadeSessionStatusClassName(embedded)} data-testid="arkade-session-loading">
      <ArkadeIcon
        className={`size-24 animate-spin ${ARKADE_SESSION_LOADING_SPIN_DURATION_CLASS}`}
      />
      <h1 className="design-type-screen-heading">{statusHeading}</h1>
      {heading == null ? (
        <DesignCardDescription className="max-w-xl" data-testid="arkade-session-loading-comment">
          {ARKADE_SESSION_LOADING_COMMENTS[commentIndex]}
        </DesignCardDescription>
      ) : null}
    </div>
  )
}
