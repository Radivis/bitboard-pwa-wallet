import { HouseArrowRight } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { DesignNavStepper } from '@/components/design/DesignNavStepper'
import { DesignStepIndicator } from '@/components/design/DesignStepIndicator'
import { designFocusClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'
import type { ProgressStepLink } from '@/components/design/stepper-shared'
import { cn } from '@/lib/shared/utils'
import {
  BITCOIN_CODEX_APP_ORIGIN,
  MOVE_TO_BITCOIN_CODEX_GUIDE_HEADING,
  MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS,
  MOVE_TO_BITCOIN_CODEX_NEAR_ZERO_PARAGRAPH,
  moveToBitcoinCodexGuideStepContent,
  type MoveToBitcoinCodexGuideLinkDestination,
  type MoveToBitcoinCodexGuideParagraph,
} from '@/pages/guides/move-to-bitcoin-codex-guide'
import {
  GUIDE_STEP_NAV_TOGGLE_SPACER_CLASS_NAME,
  GuideStepNavChrome,
} from '@/pages/guides/GuideStepNavChrome'
import { useGuideStepNavChrome } from '@/pages/guides/useGuideStepNavChrome'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'

export function MoveToBitcoinCodexGuideStepPage({ step }: { step: number }) {
  const content = moveToBitcoinCodexGuideStepContent(step)
  const nearZeroActive = useNearZeroSecurityStore(
    (nearZeroSecurityState) => nearZeroSecurityState.active,
  )
  const { hidden, navRef, toggleHidden, mainPaddingClassName } = useGuideStepNavChrome()
  const paragraphs =
    content.showNearZeroPasswordNotice && nearZeroActive
      ? [MOVE_TO_BITCOIN_CODEX_NEAR_ZERO_PARAGRAPH, ...content.paragraphs]
      : content.paragraphs

  return (
    <>
      <div className={cn('mx-auto flex w-full flex-col items-center gap-8', mainPaddingClassName)}>
        <header className="flex w-full max-w-xl flex-col items-center gap-3">
          <h2 className={cn(designTypeClassName.screenHeading, 'flex items-center gap-3 text-center')}>
            <HouseArrowRight className="size-6 shrink-0" aria-hidden />
            {MOVE_TO_BITCOIN_CODEX_GUIDE_HEADING}
          </h2>
          <DesignStepIndicator
            currentStep={content.step}
            totalSteps={MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS.length}
          />
        </header>
        <h3
          className={cn(
            designTypeClassName.emphasis,
            'w-full max-w-xl text-center text-[var(--design-text-regular)]',
          )}
        >
          {content.title}
        </h3>
        <div
          className={cn(
            designTypeClassName.regular,
            'w-full max-w-xl space-y-4 px-0.5 text-[var(--design-text-regular)]',
          )}
        >
          {paragraphs.map((paragraph) => (
            <MoveGuideParagraphView key={moveGuideParagraphKey(paragraph)} paragraph={paragraph} />
          ))}
        </div>
      </div>
      <GuideStepNavChrome hidden={hidden} navRef={navRef} onToggle={toggleHidden}>
        <DesignNavStepper
          currentStep={content.step}
          totalSteps={MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS.length}
          renderStepLink={renderMoveToBitcoinCodexGuideStepLink}
          center={<div className={GUIDE_STEP_NAV_TOGGLE_SPACER_CLASS_NAME} aria-hidden />}
        />
      </GuideStepNavChrome>
    </>
  )
}

function moveGuideParagraphKey(paragraph: MoveToBitcoinCodexGuideParagraph): string {
  return `${paragraph.leading}${paragraph.link?.destination ?? ''}`
}

function MoveGuideParagraphView({ paragraph }: { paragraph: MoveToBitcoinCodexGuideParagraph }) {
  return (
    <p>
      {paragraph.leading}
      {paragraph.link ? (
        <MoveGuideLink destination={paragraph.link.destination} label={paragraph.link.label} />
      ) : null}
      {paragraph.trailing}
    </p>
  )
}

function MoveGuideLink({
  destination,
  label,
}: {
  destination: MoveToBitcoinCodexGuideLinkDestination
  label: string
}) {
  const className = cn(
    'text-[var(--design-status-info-description)]',
    designFocusClassName,
  )
  if (destination === 'app-origin') {
    return (
      <a href={BITCOIN_CODEX_APP_ORIGIN} target="_blank" rel="noopener noreferrer" className={className}>
        {label}
      </a>
    )
  }
  if (destination === 'settings-data-backups') {
    return (
      <Link to="/settings/security" search={{ section: 'data-backups' }} className={className}>
        {label}
      </Link>
    )
  }
  return (
    <Link to="/settings/security" search={{}} className={className}>
      {label}
    </Link>
  )
}

function renderMoveToBitcoinCodexGuideStepLink({ step, label, icon }: ProgressStepLink) {
  return (
    <Link
      to="/guides/move-to-bitcoin-codex-com/$step"
      params={{ step: String(step) }}
      replace
      aria-label={label}
    >
      {icon}
    </Link>
  )
}
