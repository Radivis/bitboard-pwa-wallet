import { PRODUCT_NOTICE_RELAY_URLS } from './product-notice-relays'
import type { LegalLocale } from '@shared/legal-locale'

const relayList = PRODUCT_NOTICE_RELAY_URLS.join(', ')

export function PrivacyPolicyChanges({ locale }: { locale: LegalLocale }) {
  if (locale === 'de') {
    return (
      <article className="space-y-4">
        <h2 className="text-[24px] leading-8 font-semibold">Dezember 2026 — Esplora-Fallback und LNURL-pay</h2>
        <p className="design-type-regular">
          Auf Mainnet, Testnet (Testnet4) und Signet kann unter Einstellungen eine zweite Esplora-URL
          gespeichert werden. Die Option Use fallback ist standardmäßig aus. Ist sie an, wird eine
          fehlgeschlagene Synchronisation, Gebührenschätzung oder ein Broadcast einmal gegen diese URL
          versucht. Der voreingestellte zweite Host ist Blockstream (blockstream.info). Ein positiv
          gelisteter Fallback, einschließlich dieser Voreinstellung, läuft über /api/esplora: Vercel sieht
          Ihre IP-Adresse und den Pfad, der zweite Betreiber sieht die Ausgangs-IP von Vercel und dieselbe
          Art von Adress- und Transaktionsabfragen. Ein nicht gelisteter benutzerdefinierter Fallback wird
          direkt kontaktiert; dieser Betreiber sieht Ihre IP-Adresse und diese Abfragen.
        </p>
        <p className="design-type-regular">
          Das Bezahlen einer LNURL (lnurl1…, lightning:LNURL… oder lnurlp://…) kontaktiert diesen
          HTTPS-Host direkt. Kann der Browser ihn nicht erreichen, versucht die gehostete App es erneut
          über /api/lnurl/fetch. Weitergeleitet werden der Empfänger-Endpunkt und danach die Callback-URL
          mit dem Betrag in Millisatoshi. Bei diesem erneuten Versuch sieht Vercel Ihre IP-Adresse und die
          vollständige URL, der LNURL-Host sieht die Ausgangs-IP von Vercel.
        </p>
        <h2 className="text-[24px] leading-8 font-semibold">Dezember 2026 — Produktmitteilungen</h2>
        <p className="design-type-regular">
          Die App kontaktiert beim Start die Relays {relayList}, um Sicherheitshinweise vom
          Ankündigungsschlüssel von Bitcoin Codex zu laden, außer Sie schalten unter Einstellungen →
          Features die Option Sicherheitshinweise aus. Diese Relays wählt die App. Sie sind
          unabhängig von den Relays, die Sie oder eine angebundene Lightning-Wallet für Nostr Wallet
          Connect vorgeben. Ankündigungen werden nur geladen, wenn Sie unter Einstellungen → Features
          die Option Ankündigungen einschalten. Hinweise bleiben in der lokalen Wallet-Datenbank,
          bis Sie die App-Daten löschen. Die Relay-Betreiber können außerhalb des EWR sitzen. Bitcoin
          Codex hat mit ihnen keinen Auftragsverarbeitungsvertrag.
        </p>
      </article>
    )
  }
  return (
    <article className="space-y-4">
      <h2 className="text-[24px] leading-8 font-semibold">December 2026 — Esplora fallback and LNURL-pay</h2>
      <p className="design-type-regular">
        On mainnet, testnet (testnet4), and signet, Settings can save a second Esplora URL. Use fallback
        is off by default. When it is on, a failed sync, fee estimate, or broadcast is tried once against
        that URL. The default second host is Blockstream (blockstream.info). An allowlisted fallback,
        including that default, goes through /api/esplora: Vercel sees your IP address and the path, and
        the second operator sees Vercel’s IP plus the same kind of address and transaction queries. A
        custom fallback that is not allowlisted is contacted directly, so that operator sees your IP
        address and those queries.
      </p>
      <p className="design-type-regular">
        Paying an LNURL (lnurl1…, lightning:LNURL…, or lnurlp://…) contacts that HTTPS host directly. If
        the browser cannot reach it, the hosted app retries through /api/lnurl/fetch. The forwarded URL
        is the payee endpoint and then the callback, which includes the amount in millisatoshis. On that
        retry Vercel sees your IP address and the full URL, and the LNURL host sees Vercel’s IP.
      </p>
      <h2 className="text-[24px] leading-8 font-semibold">December 2026 — Product notices</h2>
      <p className="design-type-regular">
        On startup the app contacts {relayList} to download security notices from the Bitcoin Codex
        announcement key, unless you turn Security notices off under Settings → Features. The app
        chooses these relays. They are independent of any Nostr Wallet
        Connect relays you or a connected Lightning wallet choose. Announcements are downloaded only
        if you turn Announcements on under Settings → Features. Notes stay in the local wallet
        database until you delete app data. The relay operators may be outside the EEA. Bitcoin Codex
        has no data-processing contract with them.
      </p>
    </article>
  )
}
