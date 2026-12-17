import type { ReactNode } from 'react'
import { Bookmark, GraduationCap } from 'lucide-react'

import { designFocusClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'
import { libraryArticleHref } from '@/lib/library/library-catalog-click'
import { LIBRARY_LEVEL_LABEL, type LibraryLevel } from '@/lib/library/library-level'
import { cn } from '@/lib/shared/utils'

export function DesignLibraryCard({
  title,
  articleSlug,
  level,
  tags,
  isBookmarked,
  showBookmark = true,
  bookmarkPending = false,
  className,
}: {
  title: string
  articleSlug: string
  level: LibraryLevel
  /** Tag links. The row sits above the stretched title; only the links take clicks. */
  tags?: ReactNode
  isBookmarked: boolean
  /** False while the bookmark query has not returned, so the icon is omitted. */
  showBookmark?: boolean
  bookmarkPending?: boolean
  className?: string
}) {
  return (
    <article
      data-slot="design-library-card"
      className={cn(
        'design-ui relative flex h-full w-full max-w-[480px] min-w-0 flex-col gap-4 rounded-[20px] px-6 py-3',
        className,
      )}
    >
      <a
        href={libraryArticleHref(articleSlug)}
        data-library-card-title=""
        data-library-article={articleSlug}
        className={cn(
          designTypeClassName.emphasis,
          'text-[var(--design-text-regular)] outline-none after:absolute after:inset-0 after:content-[""]',
        )}
      >
        {title}
      </a>
      {tags != null ? (
        <div className="pointer-events-none relative z-10 flex flex-wrap gap-4 [&_a]:pointer-events-auto">
          {tags}
        </div>
      ) : null}
      <div role="img" aria-label={LIBRARY_LEVEL_LABEL[level]} className="flex items-center justify-center gap-2">
        {Array.from({ length: level }, (_, index) => (
          <GraduationCap
            key={index}
            className="size-6 shrink-0 text-[var(--design-text-regular)]"
            aria-hidden
          />
        ))}
      </div>
      {showBookmark ? (
        <button
          type="button"
          className={cn(
            designFocusClassName,
            'absolute bottom-3 right-4 z-10 size-6 p-0 text-[var(--design-text-regular)] disabled:text-[var(--design-text-button-tertiary-disabled)]',
          )}
          data-library-bookmark={articleSlug}
          aria-pressed={isBookmarked}
          aria-label={
            isBookmarked ? `Remove ${title} from bookmarks` : `Add ${title} to bookmarks`
          }
          disabled={bookmarkPending}
        >
          <Bookmark
            className={cn('size-6', isBookmarked && 'fill-current')}
            aria-hidden
          />
        </button>
      ) : null}
    </article>
  )
}
