import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'

const EMAIL = 'michael.hrenka@protonmail.com'
const GITHUB_URL = 'https://github.com/Radivis/'
const X_URL = 'https://x.com/Radivis'
const TELEGRAM_URL = 'https://t.me/Cosmohorse'
const NOSTR_PROFILE_URL =
  'https://njump.me/npub1fc3s4vcdkvpyldkckduau9wr4dn8fpg9475rcvv859djt3zuwfysvkkpx6'

const linkClass =
  'text-foreground underline underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

/** Developer contact (Settings). Email is the primary channel; other links are for technical or informal reach-out. */
export function DeveloperContactCard() {
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Developer Contact Info</DesignCardTitle>
        <DesignCardDescription className="design-type-emphasis text-[var(--design-text-regular)]">
          Michael Hrenka
        </DesignCardDescription>
      </DesignCardHeader>
      <DesignCardContent className="design-type-regular gap-2">
        <div>
          <DesignCardDescription className="inline">E-Mail: </DesignCardDescription>
          <a className={linkClass} href={`mailto:${EMAIL}`}>
            {EMAIL}
          </a>
        </div>
        <div>
          <DesignCardDescription className="inline">GitHub: </DesignCardDescription>
          <a className={linkClass} href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            {GITHUB_URL}
          </a>
        </div>
        <div>
          <DesignCardDescription className="inline">X: </DesignCardDescription>
          <a className={linkClass} href={X_URL} target="_blank" rel="noopener noreferrer">
            @Radivis
          </a>
        </div>
        <div>
          <DesignCardDescription className="inline">Telegram: </DesignCardDescription>
          <a
            className={linkClass}
            href={TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            @Cosmohorse
          </a>
        </div>
        <div>
          <DesignCardDescription className="inline">Nostr: </DesignCardDescription>
          <a
            className={linkClass}
            href={NOSTR_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            njump.me
          </a>
        </div>
      </DesignCardContent>
    </DesignCard>
  )
}
