import { Bitcoin, DoorOpenIcon, HouseArrowRight, Signpost } from 'lucide-react'
import { DesignCardButton } from '@/components/design/DesignCardButton'
import { designButtonGroupClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'
import { showMoveToBitcoinCodexGuide } from '@/pages/guides/move-to-bitcoin-codex-guide'

export function GuidesIndexPage({
  pageHostname = window.location.hostname,
}: {
  pageHostname?: string
} = {}) {
  const showMoveGuide = showMoveToBitcoinCodexGuide(pageHostname)

  return (
    <div className="flex flex-col items-center gap-8">
      <header className="flex flex-col items-center gap-3 text-center">
        <h2 className={cn(designTypeClassName.areaHeading, 'flex items-center gap-3')}>
          <Signpost className="size-8 shrink-0" aria-hidden />
          Guides
        </h2>
        <p className={cn(designTypeClassName.regular, 'text-[var(--design-text-subdued)]')}>
          Practical step by step instructions
        </p>
      </header>
      <nav aria-label="Guides" className={cn(designButtonGroupClassName, 'gap-6')}>
        <DesignCardButton to="/guides/how-to-get-bitcoin" icon={Bitcoin}>
          How to get Bitcoin
        </DesignCardButton>
        <DesignCardButton to="/guides/introduction" icon={DoorOpenIcon}>
          Introduction
        </DesignCardButton>
        {showMoveGuide ? (
          <DesignCardButton
            to="/guides/move-to-bitcoin-codex-com"
            icon={HouseArrowRight}
            className="gap-2"
          >
            {/* Keep the host intact so the label wraps on the space after "Move to". */}
            Move to <span className="whitespace-nowrap">bitcoin-codex.com</span>
          </DesignCardButton>
        ) : null}
      </nav>
    </div>
  )
}
