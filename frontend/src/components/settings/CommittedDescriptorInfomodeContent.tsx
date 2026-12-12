import {
  INFOMODE_CONTENT_CLASS,
  InfomodeHeading,
  InfomodeParagraph,
} from '@/components/infomode/InfomodeContentShared'
import { ArticleLink } from '@/lib/library/article-shared'


const DESCRIPTORS_ARTICLE_SLUG = 'what-are-descriptors-and-descriptor-wallets' as const

/**
 * Rich Infomode body for the receiving descriptor on Receive.
 * Must be a no-props component for InfomodeWrapper.
 */
export function CommittedDescriptorInfomodeContent() {
  return (
    <div className={INFOMODE_CONTENT_CLASS}>
      <InfomodeHeading>Output descriptors</InfomodeHeading>
      <InfomodeParagraph>
        An <strong className="design-type-emphasis">output descriptor</strong> is a
        compact text recipe that tells wallet software how to derive addresses and sign spends—paths,
        script types, and extended public keys—without storing the seed phrase in that form.
      </InfomodeParagraph>
      <InfomodeParagraph>
        Bitcoin Codex keeps a <strong className="design-type-emphasis">descriptor wallet</strong>{' '}
        per Bitcoin network, address type, and account: one external (receiving) descriptor and one
        internal (change) descriptor. The line below is your{' '}
        <strong className="design-type-emphasis">external / receiving</strong>{' '}
        descriptor; change outputs use the internal descriptor, which is not shown here.
      </InfomodeParagraph>
      <InfomodeParagraph>
        You may notice the <strong className="design-type-emphasis">same</strong> text when
        switching between some networks (for example Testnet, Signet, and Labnet): the string mostly
        describes your keys and paths, not which chain you are connected to. Bitcoin Codex still{' '}
        <strong className="design-type-emphasis">stores each network’s wallet
        separately</strong>, because Testnet, Signet, Labnet, and the others are different networks with
        different coins and history—your balances and activity must not get mixed together.
      </InfomodeParagraph>
      <InfomodeParagraph>
        Treat this string as sensitive metadata: it can reveal xpub fingerprints and derivation
        structure. For a friendly introduction with links to related topics, read{' '}
        <ArticleLink slug={DESCRIPTORS_ARTICLE_SLUG}>Descriptors and descriptor wallets</ArticleLink>
        {' '}
        in the Library.
      </InfomodeParagraph>
    </div>
  )
}
