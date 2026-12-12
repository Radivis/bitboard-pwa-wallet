import type { LegalEntity } from '../legal-entity/legal-entity'
import {
  hasLegalEntityData,
  legalEntityAddressLines,
} from '../legal-entity/legal-entity'
import { DesignCardDescription } from '@/components/design/DesignCard'

type LegalEntityFieldsProps = {
  entity: LegalEntity
  className?: string
  /** Classes for name and address lines. */
  lineClassName?: string
  /** Applied to the mailto link. */
  emailLinkClassName?: string
}

const defaultLine = 'whitespace-pre-wrap'
const defaultEmailLink =
  'text-muted-foreground underline underline-offset-2 hover:text-foreground'

export function LegalEntityFields({
  entity,
  className,
  lineClassName = defaultLine,
  emailLinkClassName = defaultEmailLink,
}: LegalEntityFieldsProps) {
  if (!hasLegalEntityData(entity)) return null

  const name = entity.name.trim()
  const addressLines = legalEntityAddressLines(entity.address)
  const addressText = addressLines.join('\n')
  const email = entity.email.trim()

  return (
    <div className={className}>
      {name ? <DesignCardDescription className={lineClassName}>{name}</DesignCardDescription> : null}
      {addressText ? (
        <DesignCardDescription className={lineClassName}>{addressText}</DesignCardDescription>
      ) : null}
      {email ? (
        <p className="design-type-regular">
          <a href={`mailto:${email}`} className={emailLinkClassName}>
            {email}
          </a>
        </p>
      ) : null}
    </div>
  )
}
