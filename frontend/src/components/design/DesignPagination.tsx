import { useEffect, useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react'

import { DesignNavButton } from '@/components/design/DesignNavButton'
import { DesignOptionMenu } from '@/components/design/DesignOptionMenu'
import { designTypeClassName } from '@/components/design/design-type'
import { stepperButtonClassName, stepperClusterClassName } from '@/components/design/stepper-shared'
import { cn } from '@/lib/shared/utils'

export interface DesignPaginationProps {
  /** One-based page. Values outside 1..totalPages are clamped. */
  page: number
  totalPages: number
  onPageChange: (page: number) => void
  /** Accessible name of the landmark, the page field, the page trigger, and the page list. */
  ariaLabel?: string
}

/** The page menu shows five rows. A sixth page would scroll, so the field takes over. */
const PAGE_MENU_MAX_PAGES = 5

const pageStepButtonClassName = cn(stepperButtonClassName, 'disabled:opacity-50')

const pageNumberFieldClassName = cn(
  'design-ui inline-flex h-12 shrink-0 items-center gap-2 rounded-[20px] border border-[var(--design-nav-stroke)] bg-[var(--design-nav-background)] px-3 text-[var(--design-text-regular)] outline-none focus-within:ring-2 focus-within:ring-[var(--design-focus-ring)]',
  designTypeClassName.button,
)

const pageNumberInputClassName =
  'w-[4ch] bg-transparent text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

function resolveTotalPages(totalPages: number) {
  if (!Number.isFinite(totalPages)) return 1
  return Math.max(1, Math.trunc(totalPages))
}

function clampPage(page: number, totalPages: number) {
  if (!Number.isFinite(page)) return 1
  return Math.min(Math.max(1, Math.trunc(page)), totalPages)
}

function pageLabel(page: number, totalPages: number) {
  return `${page} of ${totalPages}`
}

function pageMenuOptions(totalPages: number) {
  return Array.from({ length: totalPages }, (_, index) => {
    const pageNumber = index + 1
    return { value: String(pageNumber), label: pageLabel(pageNumber, totalPages) }
  })
}

/** Digits commit as a page clamped into range. Anything else is discarded. */
function parsePageDraft(draft: string, totalPages: number): number | null {
  if (!/^\d+$/.test(draft.trim())) return null
  return clampPage(Number(draft), totalPages)
}

export function DesignPagination({
  page,
  totalPages,
  onPageChange,
  ariaLabel = 'Page',
}: DesignPaginationProps) {
  const safeTotalPages = resolveTotalPages(totalPages)
  const safePage = clampPage(page, safeTotalPages)
  const usesPageMenu = safeTotalPages <= PAGE_MENU_MAX_PAGES
  const [pageDraft, setPageDraft] = useState(() => String(safePage))

  useEffect(() => {
    setPageDraft(String(safePage))
  }, [safePage])

  function commitPageDraft() {
    const parsedPage = parsePageDraft(pageDraft, safeTotalPages)
    if (parsedPage == null) {
      setPageDraft(String(safePage))
      return
    }
    setPageDraft(String(parsedPage))
    if (parsedPage !== safePage) onPageChange(parsedPage)
  }

  function discardDraftAndMoveTo(nextPage: number) {
    setPageDraft(String(safePage))
    onPageChange(nextPage)
  }

  function keepPageFieldFocused(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault()
  }

  const pageFieldPointerDown = usesPageMenu ? undefined : keepPageFieldFocused

  return (
    <nav
      data-slot="design-pagination"
      aria-label={ariaLabel}
      className="flex items-center gap-2 px-3 py-2"
    >
      <div className={stepperClusterClassName}>
        <PageStepButton
          label="First page"
          disabled={safePage <= 1}
          onClick={() => discardDraftAndMoveTo(1)}
          onPointerDown={pageFieldPointerDown}
          icon={<ChevronFirst aria-hidden />}
        />
        <PageStepButton
          label="Previous page"
          disabled={safePage <= 1}
          onClick={() => discardDraftAndMoveTo(safePage - 1)}
          onPointerDown={pageFieldPointerDown}
          icon={<ChevronLeft aria-hidden />}
        />
      </div>
      {usesPageMenu ? (
        <DesignOptionMenu
          ariaLabel={ariaLabel}
          value={String(safePage)}
          options={pageMenuOptions(safeTotalPages)}
          triggerSlot="design-pagination-trigger"
          menuSlot="design-pagination-menu"
          onValueChange={(nextPage) => onPageChange(Number(nextPage))}
        />
      ) : (
        <PageNumberField
          ariaLabel={ariaLabel}
          totalPages={safeTotalPages}
          draft={pageDraft}
          onDraftChange={setPageDraft}
          onCommit={commitPageDraft}
        />
      )}
      <div className={stepperClusterClassName}>
        <PageStepButton
          label="Next page"
          disabled={safePage >= safeTotalPages}
          onClick={() => discardDraftAndMoveTo(safePage + 1)}
          onPointerDown={pageFieldPointerDown}
          icon={<ChevronRight aria-hidden />}
        />
        <PageStepButton
          label="Last page"
          disabled={safePage >= safeTotalPages}
          onClick={() => discardDraftAndMoveTo(safeTotalPages)}
          onPointerDown={pageFieldPointerDown}
          icon={<ChevronLast aria-hidden />}
        />
      </div>
    </nav>
  )
}

function PageNumberField({
  ariaLabel,
  totalPages,
  draft,
  onDraftChange,
  onCommit,
}: {
  ariaLabel: string
  totalPages: number
  draft: string
  onDraftChange: (draft: string) => void
  onCommit: () => void
}) {
  const pageNumberInputId = useId()
  const pageTotalId = useId()

  function commitOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    onCommit()
  }

  return (
    <div className={pageNumberFieldClassName}>
      <label htmlFor={pageNumberInputId} className="sr-only">
        {ariaLabel}
      </label>
      <input
        id={pageNumberInputId}
        className={pageNumberInputClassName}
        type="number"
        inputMode="numeric"
        min={1}
        max={totalPages}
        value={draft}
        aria-describedby={pageTotalId}
        onChange={(event) => onDraftChange(event.target.value)}
        onBlur={onCommit}
        onKeyDown={commitOnEnter}
      />
      <span id={pageTotalId} className="whitespace-nowrap">
        of {totalPages}
      </span>
    </div>
  )
}

function PageStepButton({
  label,
  disabled,
  onClick,
  onPointerDown,
  icon,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void
  icon: ReactNode
}) {
  return (
    <DesignNavButton
      className={pageStepButtonClassName}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      onPointerDown={onPointerDown}
    >
      {icon}
    </DesignNavButton>
  )
}
