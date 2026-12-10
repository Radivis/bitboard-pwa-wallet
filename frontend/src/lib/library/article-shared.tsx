import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
} from '@/components/design/DesignCard'
import { designTypeClassName } from '@/components/design/design-type'

const linkClass = 'text-link underline-offset-4 hover:underline'

const sectionHeadingClass =
  `design-ui ${designTypeClassName.emphasis} text-[var(--design-text-card-title)]`

const sectionBodyClass =
  `gap-3 ${designTypeClassName.regular} text-[var(--design-text-card-description)]`

/** Article body stack. Spaces section cards; links use the Neutral primary. */
export const ARTICLE_BODY_CLASS =
  `design-ui space-y-6 ${designTypeClassName.regular} text-[var(--design-text-card-description)]`

/** Article page title. Screen heading; color follows the card title token. */
export const LIBRARY_ARTICLE_TITLE_CLASS =
  `design-ui ${designTypeClassName.screenHeading} text-[var(--design-text-card-title)]`

/** One card per section (e.g. In a Nutshell, How it Works, or a custom title). */
export function ArticleSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <DesignCard>
        <DesignCardHeader>
          <h2 className={sectionHeadingClass}>{title}</h2>
        </DesignCardHeader>
        <DesignCardContent className={sectionBodyClass}>{children}</DesignCardContent>
      </DesignCard>
    </section>
  )
}

/** Internal link to another library article by slug. */
export function ArticleLink({ slug, children }: { slug: string; children: ReactNode }) {
  return (
    <Link to="/library/articles/$slug" params={{ slug }} className={linkClass}>
      {children}
    </Link>
  )
}
