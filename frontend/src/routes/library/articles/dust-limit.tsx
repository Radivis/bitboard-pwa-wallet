import { ArticleLink, ArticleSection, ARTICLE_BODY_CLASS } from '@/lib/library/article-shared'
import type { LibraryArticle } from '@/lib/library/library-article'

export const article: LibraryArticle = {
  slug: 'dust-limit',
  title: 'Dust Limit',
  tagIds: ['bitcoin', 'blockchain', 'wallets'],
  level: 2,
  body: (
    <div className={ARTICLE_BODY_CLASS}>
      <ArticleSection title="In a Nutshell">
        <p>
          The <strong>dust limit</strong> is the smallest output nodes will usually relay. Below it,
          spending the coin later would cost more in fees than the coin is worth, so the network
          treats it as spam rather than as money.
        </p>
      </ArticleSection>

      <ArticleSection title="How it Works">
        <p>
          A Bitcoin payment creates <ArticleLink slug="what-is-a-utxo">UTXOs</ArticleLink>: chunks
          of value locked to an address. Spending one of those chunks later means adding it as an
          input, and inputs take block space. Miners charge for that space. See{' '}
          <ArticleLink slug="fees-and-mining-rewards">Fees and mining rewards</ArticleLink>.
        </p>
        <p>
          Full nodes apply a <strong>relay policy</strong>, not a consensus rule. If an output is
          worth less than the fee to spend it at the dust relay rate, the node refuses to pass the
          transaction on. The default rate is 3 satoshis per virtual byte. The familiar{' '}
          <strong>546 satoshi</strong> figure is that rule applied to a legacy single-signature
          output.
        </p>
        <p>
          Wallets stay above the limit on purpose. A payment that would leave a tiny change output
          either folds that sliver into the fee or adjusts the amount. Creating outputs that nodes
          will not relay wastes the coins and bloats the set of outputs everyone has to remember.
        </p>
      </ArticleSection>

      <ArticleSection title="How it Really Works">
        <p>
          The limit scales with the script. A larger output, or a larger input needed to spend it,
          needs more satoshis before the same fee rate calls it economical. At the default dust
          relay rate, a legacy pay-to-public-key-hash output is dust below <strong>546 sats</strong>.
          A native SegWit pay-to-witness-public-key-hash output is dust below about{' '}
          <strong>294 sats</strong>. A Taproot output sits a bit higher than that SegWit figure,
          because the output itself is larger.
        </p>
        <p>
          Consensus will accept a smaller output if a miner includes it. Most nodes still will not
          relay it, so a transaction that depends on the open mempool usually has to clear the
          policy limit. Operators can raise or lower their own dust relay fee, which moves the
          number. 546 sats is a widely cited default, not a law of the chain.
        </p>
        <p>
          For what happens when a wallet would create one of these outputs anyway, see{' '}
          <ArticleLink slug="dust-transactions">Dust Transactions</ArticleLink>.
        </p>
      </ArticleSection>

      <ArticleSection title="Aside">
        <aside className="flex flex-col gap-3">
          <p>
            The dust limit applies to outputs published on the Bitcoin chain. Some{' '}
            <ArticleLink slug="layer-2-networks">layer 2 networks</ArticleLink>, such as{' '}
            <ArticleLink slug="the-lightning-network">Lightning</ArticleLink>, can move smaller
            amounts. Those payments update a balance off-chain instead of creating a new on-chain
            output, so the relay rule never sees them.
          </p>
          <p>
            The channel or account that holds those payments was still opened with an on-chain
            output above the limit. When that position is settled back to the chain, each published
            output has to clear the dust limit again. A leftover below it is usually folded into
            the fee rather than broadcast as its own coin.
          </p>
        </aside>
      </ArticleSection>

      <ArticleSection title="How Bitcoin Codex Handles This">
        <p>
          Bitcoin Codex uses one floor, <strong>546 sats</strong>, for send previews and the Lab. That
          matches the stricter legacy limit, so a payment that clears it also clears the lower
          SegWit and Taproot thresholds at the default relay rate. Lab random transactions draw an
          amount from a log-normal distribution. A draw below this floor is discarded and rolled
          again.
        </p>
      </ArticleSection>
    </div>
  ),
}
