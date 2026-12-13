import { PRODUCT_NOTICE_RELAY_URLS } from './product-notice-relays'
import type { LegalLocale } from '@shared/legal-locale'

const relayList = PRODUCT_NOTICE_RELAY_URLS.join(', ')

export function PrivacyPolicyChanges({ locale }: { locale: LegalLocale }) {
  if (locale === 'de') {
    return (
      <article className="space-y-4">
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
