import {
  ARTICLE_BODY_CLASS,
  ArticleLink,
  ArticleSection,
  OfficialArkadeDocumentationSection,
} from '@/lib/library/article-shared'
import type { LibraryArticle } from '@/lib/library/library-article'

export const article: LibraryArticle = {
  slug: 'arkade-exits-explained',
  title: 'Exiting Arkade to on-chain',
  tagIds: ['bitcoin', 'wallets', 'security'],
  level: 3,
  body: (
    <div className={ARTICLE_BODY_CLASS}>
      <ArticleSection title="In a Nutshell">
        <p>
          <strong>Exiting</strong> moves Bitcoin from Arkade back to a normal on-chain{' '}
          <code className="design-type-addresses">bc1</code> address. Bitcoin Codex offers two paths:{' '}
          <strong>collaborative</strong> (with the operator, usually faster) and{' '}
          <strong>unilateral</strong> (without the operator, slower but trustless per VTXO).
        </p>
      </ArticleSection>

      <ArticleSection title="Offboard">
        <p>
          You ask the Arkade operator to batch your virtual balance units (VTXOs) into one on-chain
          withdrawal to your destination. You need network access to the operator. Fees include the
          operator&apos;s settlement policy and normal on-chain miner costs. The Offboard
          page shows estimates before you confirm.
        </p>
        <p>
          <strong>When to use it:</strong> You want the fastest, simplest way to cash out to on-chain
          and the operator is reachable.
        </p>
      </ArticleSection>

      <ArticleSection title="Unilateral exit">
        <p>
          You reclaim a <strong>single VTXO</strong> without operator cooperation by{' '}
          <strong>unrolling</strong> its on-chain chain, waiting for a timelock (CSV), then{' '}
          <strong>completing</strong> to your bc1 address. Each unroll step costs miner fees paid
          from a small <strong>bumper wallet</strong> (a dedicated on-chain fee wallet inside
          Bitcoin Codex).
        </p>
        <p>
          <strong>When to use it:</strong> The operator is down, cooperative exit is unavailable, or
          you need to recover one specific VTXO.
        </p>
        <p>
          Unilateral exit carries real risks—fund seizure if you stall while the server is online,
          and high fees when many users exit at once. Read{' '}
          <ArticleLink slug="risks-of-arkade-unilateral-exits">
            Risks of Arkade unilateral exit
          </ArticleLink>{' '}
          before starting.
        </p>
      </ArticleSection>

      <ArticleSection title="Autonomous mode">
        <p>
          <strong>Autonomous mode</strong> (Management → Arkade panel) is an explicit, persistent
          trust switch for this operator. Use it when the ASP is down <em>or</em> when you do not
          want to contact it: the wallet reuses cached operator parameters and per-VTXO exit
          materials from your last successful sync, and will not call the operator again until you
          turn the switch off—including after unlock or reload.
        </p>
        <p>
          While autonomous mode is on, only unilateral exit stays available—offboard,
          sends, renewals, recoverable settlement, and signer migration are blocked. Esplora is still
          required for broadcast, UTXO lookup, and timelock checks. Sync with the operator while you
          still trust it so exit materials are prefetched before you need autonomous mode.
        </p>
      </ArticleSection>

      <ArticleSection title="Bumper wallet">
        <p>
          Fund the bumper wallet with a small on-chain send if unilateral exit warns of insufficient
          balance. It is only used for unroll transaction fees—not your main Arkade balance.
        </p>
      </ArticleSection>

      <ArticleSection title="Related topics">
        <p>
          VTXOs must be renewed while offchain—see{' '}
          <ArticleLink slug="arkade-vtxo-expiry">VTXO expiry and renewal</ArticleLink>. What each
          exit reveals on the chain is covered in{' '}
          <ArticleLink slug="privacy-in-ark">Privacy in Ark</ArticleLink>. For unilateral
          exit risks see{' '}
          <ArticleLink slug="risks-of-arkade-unilateral-exits">
            Risks of Arkade unilateral exit
          </ArticleLink>
          . For Arkade basics, read{' '}
          <ArticleLink slug="arkade-bitcoin-codex">Arkade in Bitcoin Codex</ArticleLink> and{' '}
          <ArticleLink slug="what-is-a-vtxo">What is a VTXO?</ArticleLink>.
        </p>
      </ArticleSection>

      <OfficialArkadeDocumentationSection />
    </div>
  ),
}
