/**
 * German privacy policy body — single source for landing + PWA.
 * Styling comes from the parent `PrivacyPolicyLayout` / article classes.
 *
 * Imports use cross-project-safe aliases (@legal-entity-fields, @legal-entity)
 * so this file resolves both from the frontend (PWA) Vite config and from the
 * landing-page Vite config.
 */
import { LegalEntityFields } from '@legal-entity-fields'
import { legalEntity } from '@legal-entity'

export function PrivacyPolicyDe() {
  return (
    <>
      <h1>Datenschutzerklärung</h1>
      <p>
        Diese Datenschutzerklärung gilt für die Marketing-Website (Landing Page) und die
        Bitcoin Codex Web-App (Progressive Web App, „PWA“) als gemeinsame Information —
        mit klar getrennten Abschnitten, je nachdem welche Datenverarbeitung für welche Oberfläche
        relevant ist.
      </p>

      <h2>1. Verantwortlicher</h2>
      <p>
        Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO) ist:
      </p>
      <LegalEntityFields entity={legalEntity} className="mb-3 space-y-1" />
      <p>
        Für Anfragen zum Datenschutz erreichen Sie den Betreiber vorzugsweise per E-Mail an die oben
        genannte Adresse. Inhalte solcher E-Mails verarbeitet der Betreiber auf Grundlage von{' '}
        <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> zur Bearbeitung Ihres Anliegens und
        löschen sie, sobald sie hierfür nicht mehr erforderlich sind, vorbehaltlich gesetzlicher
        Aufbewahrungspflichten.
      </p>
      <p>
        <strong>Datenschutzbeauftragter:</strong> Ein betrieblicher Datenschutzbeauftragter ist
        nicht bestellt.
      </p>

      <h2>2. Hosting</h2>
      <p>
        Die Landing Page und die Bitcoin Codex-App werden über <strong>Vercel</strong> (
        <strong>Vercel Inc.</strong>, USA) als Hosting- und Edge-Plattform ausgeliefert.
      </p>
      <p>
        Bei jedem Aufruf entstehen technisch notwendige Zugriffs- und Sicherheitsprotokolle (u. a.
        IP-Adresse, Zeitstempel, angeforderte URL und technische Metadaten). Diese Logs sind für den
        sicheren und stabilen Betrieb jeder öffentlich erreichbaren Website unvermeidbar.
      </p>
      <p>
        Vercel verarbeitet diese Daten im Auftrag des Betreibers zur Erbringung des Hostings. Die Speicherung
        erfolgt nur für kurze Zeiträume (auf dem Hobby-Plan in der Regel wenige Stunden bis maximal
        wenige Tage, je nach Art des Logs). Einzelheiten finden Sie in der{' '}
        <a
          href="https://vercel.com/legal/privacy-policy"
          className="text-link underline underline-offset-4"
          target="_blank"
          rel="noopener noreferrer"
        >
          Vercel Privacy Policy
        </a>
        .
      </p>
      <p>
        Eine weitergehende Verarbeitung oder Weitergabe dieser Daten zu anderen Zwecken erfolgt nicht.
      </p>
      <p>
        In der aktuellen Auslieferung sind keine zusätzlichen Drittanbieter-Tools wie Web-Analytics
        oder Werbe-Tracker eingebunden.
      </p>

      <h2>3. Marketing-Website (Landing Page)</h2>
      <p>
        Die Landing Page dient der Information über das Produkt. Beim Aufruf entstehen die üblichen
        technischen Zugriffsdaten (siehe Abschnitt Hosting).
      </p>
      <p>
        Darüber hinaus wird Ihre Sprachauswahl für rechtliche Texte (Deutsch/Englisch) lokal im
        Browser gespeichert (<code>localStorage</code>, Schlüssel{' '}
        <code>bitcoin-codex.legalLocale</code>).
      </p>
      <p>
        Diese Speicherung ist eine Komfortfunktion, die eine wiederholte Sprachauswahl beim Neuladen
        der Seite vermeidet. Sie erfolgt auf Grundlage des berechtigten Interesses des Betreibers (
        <strong>Art. 6 Abs. 1 lit. f DSGVO</strong>) an einer verbesserten Nutzererfahrung. Eine
        Einwilligung ist nicht erforderlich, da es sich um eine einfache Präferenzspeicherung ohne
        Tracking- oder Profiling-Zweck handelt. Die Daten bleiben im Browser gespeichert, bis Sie den
        Cache bzw. die Website-Daten manuell löschen.
      </p>

      <h2>4. Wallet-App (PWA)</h2>
      <p>
        Die Bitcoin Codex-App ist eine integrierte Bitcoin-Lernplattform, die praktisches
        Wallet-Management, sicheres Experimentieren im Lab und eine Knowledge-Base (Library) zu
        Bitcoin und Lightning kombiniert. Bitcoin Codex <strong>betreibt kein Wallet-Backend</strong>, das
        Ihre Schlüssel, Deskriptoren oder Kontostände speichert: Wallet-Logik und Verschlüsselung
        laufen in Ihrem Browser, und sensible App-Daten bleiben auf Ihrem Gerät.
      </p>
      <p>
        In der <strong>auf Vercel gehosteten Produktionsversion</strong> umfasst das Deployment{' '}
        <strong>minimale serverlose API-Routen</strong> unter <code>/api/esplora</code>,{' '}
        <code>/api/fiat-rates</code>, <code>/api/faucet</code> und — sofern Sie{' '}
        <strong>Arkade</strong> nutzen — <code>/api/arkade/operator</code>, die HTTP-Anfragen aus dem
        Browser <strong>nur</strong> an <strong>auf Positivlisten stehende</strong> Drittanbieter{' '}
        <strong>weiterleiten</strong>: öffentliche Esplora-Dienste und (für Testnetze) Faucet-Websites,
        — für die <strong>optionale Mainnet-Anzeige in Fiat-Nennung</strong> — die öffentlichen
        Ticker-APIs von <strong>Kraken</strong>, <strong>CoinGecko</strong> oder{' '}
        <strong>Blockchain.com</strong> (je nach dem unter <strong>Einstellungen</strong> gewählten{' '}
        <strong>Wechselkurs-Dienst</strong>) sowie — für <strong>optionales Arkade</strong> — öffentliche
        Arkade-Betreiber auf <strong>Mainnet</strong> und <strong>Signet</strong>. Dies dient dem
        Erreichen dieser Hosts aus dem Browser ohne Cross-Origin-Probleme. Die Routen leiten Anfragen
        und Antworten weiter; sie implementieren keine Wallet-Logik und werden nicht genutzt, um Ihre
        Wiederherstellungsdaten zu speichern. Schlägt eine direkte Browser-Anfrage an eine{' '}
        <strong>LNURL-pay</strong>-HTTPS-Adresse fehl, kann die gehostete App zusätzlich{' '}
        <code>/api/lnurl/fetch</code> aufrufen. Diese Route leitet die HTTPS-URL der von Ihnen
        begonnenen Zahlung weiter (siehe Abschnitt 8). Sie ist nicht auf die obige Host-Positivliste
        beschränkt; Nicht-HTTPS-Ziele und Adressen in privaten Netzen werden abgelehnt. Traffic der
        optionalen <strong>Bark</strong>-Schicht wird{' '}
        <strong>nicht</strong> weitergeleitet; Ihr Browser kontaktiert die Bark-Dienste von Second
        direkt (siehe Abschnitt 7).
      </p>
      <p>
        Wallet-relevante Daten werden in einer <strong>SQLite</strong>-Datenbank im{' '}
        <strong>Origin Private File System (OPFS)</strong> gespeichert. Der In-App-Lab-Simulator
        nutzt eine <strong>weitere, getrennte</strong> SQLite-Datei in OPFS für lokale
        Simulationsdaten.
      </p>
      <p>
        Innerhalb der Wallet-Datenbank werden optional Lesezeichen und die Historie zuletzt
        angesehener Artikel der Library gespeichert, um die Navigation in der Knowledge-Base zu
        erleichtern. Diese Komfort-Funktion dient einer besseren Lern-Erfahrung.
      </p>
      <p>
        Für einen datenschutzorientierten Reset bietet die App unter{' '}
        <strong>Einstellungen → Sicherheit</strong> die Funktion{' '}
        <strong>„Alle App-Daten löschen“</strong>.
      </p>
      <p>
        Nutzen Sie diese Funktion nur, wenn Sie verstehen, dass Sie zur Wiederherstellung von
        Guthaben eine Seed-Phrase-Sicherung oder ein signiertes Wallet-Exportarchiv benötigen —
        Bitcoin Codex kann gelöschte lokale Daten nicht für Sie wiederherstellen. Lokale Daten können Sie
        auch entfernen, indem Sie Website- oder App-Daten für diesen Ursprung im Browser löschen; die
        Nutzung der genannten Funktion in der App wird jedoch weiterhin{' '}
        <strong>ausdrücklich empfohlen</strong>, weil Umfang und Bestätigungsschritte dort klar
        geführt sind.
      </p>
      <p>
        Die PWA registriert zusätzlich einen <strong>Service Worker</strong> und nutzt den{' '}
        <strong>Cache Storage</strong> des Browsers für statische Assets (technisch erforderlich für
        Offline-Betrieb, enthält keine personenbezogenen Inhalte).
      </p>
      <p>
        Für einmalig ausgeblendete Hinweisbanner (z. B. zu Near-Zero-Security oder einer noch
        fehlenden Seed-Phrase-Sicherung) nutzt die PWA zusätzlich den{' '}
        <strong>sessionStorage</strong> des Browsers. Diese Einträge sind tab-bezogen und
        verschwinden beim Schließen des Tabs; sie enthalten keine personenbezogenen Inhalte.
      </p>

      <h2>5. Netzwerkzugriff (Esplora, Wechselkurse und Test-Faucets)</h2>
      <p>
        Damit die App Blockchain-Informationen abrufen kann, baut sie Verbindungen zu den von Ihnen
        unter <strong>Einstellungen</strong> konfigurierten <strong>Esplora</strong>-Endpunkten auf.
        Esplora ist eine Block-Explorer-API (HTTP(S)-Schnittstelle zu Blockchain-Daten). Für{' '}
        <strong>Standard- und andere positiv gelistete</strong> Esplora-Basis-URLs auf{' '}
        <strong>Mainnet, Testnet und Signet</strong> ruft die <strong>gehostete</strong> PWA typischerweise{' '}
        <strong>same-origin</strong>-URLs auf (Pfade unter <code>/api/esplora/…</code>), und{' '}
        <strong>Vercel</strong> leitet diese Anfragen an den passenden öffentlichen Esplora-Host
        weiter (siehe <strong>Hosting</strong> und <strong>Wallet-App</strong>). Bei{' '}
        <strong>benutzerdefinierten</strong> Esplora-URLs, die <strong>nicht</strong> auf dieser Liste
        stehen, kontaktiert Ihr Browser die konfigurierte Adresse in der Regel <strong>direkt</strong>.
      </p>
      <p>
        Wenn Sie eine <strong>benutzerdefinierte</strong> Esplora-URL nutzen, die <strong>nicht</strong>{' '}
        auf der Positivliste steht, kontaktiert Ihr Browser diesen Host <strong>direkt</strong>. Der{' '}
        <strong>Esplora-Betreiber</strong> sieht dann Ihre <strong>IP-Adresse</strong> und übliche
        Verbindungsmetadaten (z. B. TLS).
      </p>
      <p>
        Wird der <strong>gehostete Proxy</strong> genutzt (Standard- und andere positiv gelistete
        Basis-URLs), empfängt <strong>Vercel</strong> Ihre Browser-Anfrage zuerst — einschließlich
        Ihrer <strong>IP-Adresse</strong> sowie des angeforderten Pfads und der Abfragezeichenkette,
        die Blockchain-Objekte widerspiegeln kann, die Ihre Wallet abruft (z. B. Adressen und
        Transaktions-IDs). <strong>Vercel</strong> leitet die Anfrage an den Esplora-Betreiber
        weiter. Der Esplora-Betreiber sieht die <strong>Ausgangs-IP-Adresse von Vercel</strong>,{' '}
        <strong>nicht</strong> Ihre, kann aber den weitergeleiteten Anfragepfad und -inhalt auf
        seiner Seite weiterhin im Klartext sehen. Welche konkreten Anfragen ausgehen, hängt von Ihrer
        Nutzung der Wallet ab (z. B. Kontostand-Synchronisation, Transaktionslisten, Broadcast).
      </p>
      <p>
        Wenn Sie den Bildschirm für <strong>On-Chain-Versendung</strong> nutzen, ruft die App außerdem{' '}
        <strong>Hinweise zu empfohlenen Gebührensätzen</strong> von Ihrem konfigurierten Esplora-Server ab
        (REST-API <strong><code>/fee-estimates</code></strong>). Die Antworten sind aggregierte,
        netzwerkweite Gebühreninformationen und enthalten keine Angaben zu Ihrer konkreten Transaktion.
        Die Anfrage folgt derselben Weiterleitung wie anderer Esplora-Traffic, einschließlich eines
        Fallback-Versuchs, wenn <strong>Use fallback</strong> eingeschaltet ist: Bei Nutzung des
        gehosteten Proxys sieht <strong>Vercel</strong> Ihre IP; der Esplora-Betreiber sieht die{' '}
        <strong>Ausgangs-IP von Vercel</strong>, nicht Ihre.
      </p>
      <p>
        Auf <strong>Mainnet</strong>, <strong>Testnet</strong> (Testnet4) und <strong>Signet</strong> können
        Sie unter <strong>Einstellungen</strong> eine zweite Esplora-URL speichern und{' '}
        <strong>Use fallback</strong> einschalten. Die Option ist <strong>standardmäßig aus</strong>.
        Der voreingestellte zweite Host ist <strong>Blockstream</strong> (<strong>blockstream.info</strong>;
        auf Testnet die Testnet4-API von Blockstream). Solange Use fallback eingeschaltet ist, wird
        eine fehlgeschlagene Esplora-Operation <strong>einmal</strong> gegen diese zweite URL versucht. Das
        umfasst eine Kontostand-Synchronisation, eine Gebührensatz-Schätzung und das Broadcasten einer
        Transaktion; derselbe erneute Versuch gilt auch für andere Esplora-Aufrufe der App, einschließlich
        einer Lightning-Chain-Tip-Prüfung sowie der Gebühren und des abschließenden Claim-Broadcasts eines
        Bark-Notfall-Exits. Eine Primärantwort mit HTTP 400 oder 404 wird nicht erneut versucht. Es gelten
        dieselben Weiterleitungsregeln. Blockstream und jeder andere <strong>positiv gelistete</strong>{' '}
        Fallback laufen über <code>/api/esplora</code>: <strong>Vercel</strong> sieht Ihre{' '}
        <strong>IP-Adresse</strong> und den angeforderten Pfad, und dieser zweite Betreiber sieht die{' '}
        <strong>Ausgangs-IP von Vercel</strong> sowie dieselbe Art von Adress- und Transaktionsabfragen wie
        der primäre Betreiber. Ein <strong>benutzerdefinierter</strong> Fallback, der{' '}
        <strong>nicht</strong> auf der Positivliste steht, wird von Ihrem Browser <strong>direkt</strong>{' '}
        kontaktiert; dieser Betreiber sieht dann Ihre <strong>IP-Adresse</strong> und diese Abfragen. Jeder
        Betreiber, der den erneuten Versuch erhält, kann{' '}
        <strong>die dabei abgefragten Adressen als zu derselben Wallet gehörig zusammenfassen</strong>.
      </p>
      <p>
        Wenn Sie auf dem <strong>Mainnet</strong> Beträge in <strong>Fiat-Nennung</strong> anzeigen (oder
        entsprechende Umrechnungen für die Darstellung nutzen), fordert die App{' '}
        <strong>Bitcoin-Spotpreise</strong> beim <strong>öffentlichen Ticker-Dienst</strong> an, den Sie
        unter <strong>Einstellungen</strong> wählen — <strong>Kraken</strong>, <strong>CoinGecko</strong>{' '}
        oder <strong>Blockchain.com</strong>. Die gehostete PWA nutzt dazu <strong>same-origin</strong>-URLs
        unter <code>/api/fiat-rates/…</code>, <strong>Vercel</strong> leitet die Anfragen an die jeweilige
        öffentliche API weiter (dieselbe Proxy-Idee wie bei Esplora). Es werden <strong>keine API-Schlüssel</strong>{' '}
        übermittelt. Ihre <strong>IP-Adresse</strong> und übliche technische Metadaten sind für den{' '}
        <strong>Betreiber dieses Ticker-Dienstes</strong> (und bei Proxy-Nutzung für <strong>Vercel</strong>)
        sichtbar. Diese Kurse dienen <strong>ausschließlich der indikativen Darstellung und näherungsweisen
        Umrechnung in der Benutzeroberfläche</strong>; sie werden nicht zur Verwahrung oder zum Veranlassen
        von Buchungen genutzt.
      </p>
      <p>
        Wenn Sie <strong>Testnet- oder Signet-Faucets</strong> nutzen, kann die gehostete
        App den Faucet-Aufruf über <code>/api/faucet/…</code> statt direkt zur Faucet-Website laden —
        nach demselben Muster mit positiv gelisteter Weiterleitung. Faucet-Betreiber — und bei
        Proxy-Nutzung <strong>Vercel</strong> — sehen die üblichen Verbindungsmetadaten dieser
        HTTP-Anfragen.
      </p>
      <p>
        Der Betreiber des jeweiligen Esplora-Dienstes kann aus den von Ihrer Wallet ausgelösten
        Anfragen technisch ein <strong>Nutzungs- bzw. Transaktionsprofil</strong> rekonstruieren
        (z. B. welche Skripte/Adressen und Transaktionen abgefragt werden, wann synchronisiert wird
        und welche Transaktionen Sie broadcasten). Die Esplora-REST-Schnittstelle ist{' '}
        <strong>pro Skript/Adresse</strong> aufgebaut: Für jede bereits aufgedeckte Wallet-Adresse
        geht eine eigene Anfrage an den Server. Weil viele solcher Anfragen bei einer
        Wallet-Synchronisation oder nach einer Versendung zusammen ausgelöst werden, kann der Anbieter{' '}
        <strong>diese Adressen und Transaktionen als zu derselben Wallet gehörig zusammenfassen</strong>,
        auch ohne Ihre IP-Adresse zu kennen. <strong>TLS</strong> schützt dabei nur den Transportweg;
        entschlüsselte Anfragen sieht der Anbieter in jedem Fall.{' '}
        <strong>Eingebaute Anonymisierungsmaßnahmen auf Protokollebene</strong> (etwa über
        kompakte Blockfilter, die einen Abgleich lokal auf Ihrem Gerät erlauben würden) sind{' '}
        <strong>nicht</strong> Bestandteil von Esplora und werden von Bitcoin Codex derzeit auch nicht
        zusätzlich eingesetzt.{' '}
        <strong>Bitcoin Codex selbst hat darauf keinen Einfluss</strong>; die Wahl des Endpunkts
        und ggf. zusätzliche Schutzmaßnahmen (z. B. ein Esplora-Server unter Ihrer eigenen
        Kontrolle, Zugriff über Tor) liegen bei Ihnen.
      </p>

      <h2>6. Arkade (Offchain-VTXO-Schicht)</h2>
      <p>
        <strong>Arkade</strong> ist eine <strong>optionale</strong> Offchain-Zahlungsschicht, die Sie
        unter <strong>Einstellungen → Funktionen</strong> auf <strong>Mainnet</strong> und{' '}
        <strong>Signet</strong> aktivieren können. Sie ermöglicht es, Bitcoin als{' '}
        <strong>virtuelle Guthabeneinheiten (VTXOs)</strong> über einen{' '}
        <strong>Arkade-Betreiber</strong> (auch ASP — Ark Service Provider genannt) zu halten und zu
        bewegen, statt jede Zahlung sofort on-chain zu broadcasten. Bitcoin Codex{' '}
        <strong>verwahrt keine Arkade-Guthaben</strong> und <strong>betreibt kein Arkade-Wallet-Backend</strong>{' '}
        auf eigenen Servern; die Arkade-Logik läuft wie der übrige Wallet-Teil in Ihrem Browser.
        Arkade-Empfangskennungen (<code>ark1</code> / <code>tark1</code>) sind von Ihren on-chain{' '}
        <code>bc1</code>-Adressen <strong>getrennt</strong>.
      </p>
      <p>
        Ist Arkade aktiviert und nutzen Sie es, verbindet sich die App mit dem{' '}
        <strong>Arkade-Betreiber</strong> des jeweiligen Netzwerks. Sofern für Ihren Build kein anderer
        Betreiber konfiguriert ist, sind das die öffentlichen Betreiber unter{' '}
        <strong>arkade.computer</strong> (Mainnet), <strong>signet.arkade.sh</strong> (Signet) und{' '}
        <strong>mutinynet.arkade.sh</strong> (Mutinynet).
        Der Betreiber verarbeitet Anfragen für Kontostand- und VTXO-Synchronisation, Arkade-zu-Arkade-Versendungen,
        Boarding von Guthaben in Arkade sowie kollaborative Exits zurück auf on-chain Bitcoin. Bitcoin Codex{' '}
        <strong>betreibt den Arkade-Betreiber nicht</strong>.
      </p>
      <p>
        Aus Datenschutzsicht kann der Betreiber <strong>Verbindungsmetadaten</strong> sehen (z. B. Ihre
        IP-Adresse bei direkter Verbindung oder übliche HTTP-Metadaten bei Proxy-Nutzung — siehe unten)
        und aus dem Protokollverkehr Ihrer Wallet ein <strong>Ark-Schicht-Aktivitätsprofil</strong>{' '}
        ableiten: etwa <strong>Beträge</strong>, <strong>Zeitpunkte</strong>, beteiligte{' '}
        <strong>Ark-Adressen</strong>, Boarding- und Exit-Vorgänge sowie Metadaten zur Batch-Abwicklung.
        Weil viele solcher Anfragen über die Zeit zur gleichen Ark-Wallet-Sitzung gehören, kann der
        Betreiber <strong>diese Aktivität demselben Nutzer bzw. derselben Wallet zuordnen</strong>.{' '}
        <strong>TLS</strong> schützt nur den Transportweg; auf Betreiberseite sieht dieser die
        entschlüsselten Anfragen, die er verarbeitet. Diese Sichtbarkeit ist <strong>von der</strong>{' '}
        eines Esplora-Betreibers bei on-chain-Abfragen (Abschnitt 5) <strong>zu unterscheiden</strong>:
        Arkade-Aktivität bleibt weitgehend in der Offchain-Schicht, bis Sie boarden, exitieren oder ein
        VTXO abläuft.
      </p>
      <p>
        In der <strong>gehosteten PWA</strong> wird Arkade-Betreiber-Traffic typischerweise über{' '}
        <strong>same-origin</strong>-URLs unter <code>/api/arkade/operator/…</code> geleitet, und{' '}
        <strong>Vercel</strong> leitet diese Anfragen an den passenden positiv gelisteten öffentlichen
        Betreiber weiter (siehe <strong>Hosting</strong> und <strong>Wallet-App</strong>). Dann empfängt{' '}
        <strong>Vercel</strong> Ihre Browser-Anfrage zuerst — einschließlich Ihrer{' '}
        <strong>IP-Adresse</strong> und des angeforderten Pfads — und der Arkade-Betreiber sieht die{' '}
        <strong>Ausgangs-IP-Adresse von Vercel</strong>, <strong>nicht</strong> Ihre, kann aber den
        weitergeleiteten Anfrageinhalt auf seiner Seite weiterhin sehen. Ist eine{' '}
        <strong>benutzerdefinierte</strong> Betreiber-URL konfiguriert und wird{' '}
        <strong>ohne</strong> den gehosteten Proxy erreicht, kontaktiert Ihr Browser diesen Host{' '}
        <strong>direkt</strong>; der Betreiber kann dann Ihre <strong>IP-Adresse</strong> sehen.
      </p>
      <p>
        Jedes VTXO hat ein <strong>Ablaufdatum</strong>. Vor Ablauf muss es <strong>erneuert</strong>{' '}
        werden, um offchain ausgebbar zu bleiben; andernfalls folgt ein langsamerer on-chain-Fallback.
        Solange die App <strong>geöffnet und entsperrt</strong> ist, können Sie manuell über Ihre
        Verbindung zum Arkade-Betreiber erneuern. Ein separater optionaler Dienst — ein{' '}
        <strong>VTXO-Delegator</strong>, kompatibel mit der Fulmine-Delegator-API — kann in Ihrem Namen{' '}
        <strong>vorab signierte Erneuerungsintents</strong> einreichen, während die App{' '}
        <strong>geschlossen</strong> ist, damit Erneuerungen nicht verpasst werden. Im Arkade-Protokoll
        können diese vorab signierten Intents <strong>keine Ausgabebeträge ändern und kein Custody
        übernehmen</strong>; diese Grenze betrifft die <strong>Geldsicherheit</strong>, nicht den
        Datenschutz. Ein Delegator kann dennoch <strong>erneuerungsbezogene Metadaten</strong> sehen
        (z. B. Zeitpunkte, Gebühren und welche Erneuerungen eingereicht werden),{' '}
        <strong>Verbindungsmetadaten</strong> (z. B. IP-Adresse) und{' '}
        <strong>Nutzungsmuster</strong> ableiten (z. B. wann Ihre Wallet inaktiv ist).
      </p>
      <p>
        Bitcoin Codex <strong>betreibt derzeit keinen produktiven Delegator-Dienst</strong>. Standard-Builds
        der App werden <strong>ohne</strong> Bitcoin Codex-Delegator-URL ausgeliefert; erneuern Sie VTXOs bei
        geöffneter App, geschieht das über Ihre <strong>direkte Verbindung zum Arkade-Betreiber</strong>.
        Manche Deployments können die App per Build-Konfiguration auf einen{' '}
        <strong>Drittanbieter-Delegator</strong> verweisen; dessen Datenschutzpraktiken werden von
        Bitcoin Codex <strong>nicht</strong> kontrolliert.
      </p>
      <p>
        Der Arkade-SDK-Zustand — VTXOs, Verträge, Boarding-UTXOs und Arkade-Transaktionshistorie — wird
        lokal in Ihrer verschlüsselten Wallet-Nutzlast auf dem Gerät gespeichert. Er unterliegt denselben{' '}
        <strong>App-Passwort-Verschlüsselungsregeln</strong> wie im Verschlüsselungsabschnitt unten
        beschrieben. Das erneute Öffnen der Wallet erfordert den Betreiber nicht; kooperative Online-Aktionen
        (Versenden, Boarding, Erneuern, Exit) kontaktieren weiterhin den Betreiber und — sofern
        konfiguriert — einen Delegator.
      </p>
      <p>
        Arkade bedeutet einen Kompromiss: Sie können <strong>Geschwindigkeit und Komfort</strong> bei
        Offchain-Zahlungen gewinnen, aber Arkade-Betreiber — und ein optionaler Delegator — werden zu{' '}
        <strong>vertrauenswürdigen Dritten</strong>, die Metadaten über Ihre Ark-Schicht-Aktivität sehen
        können, getrennt vom on-chain-Bild, das Esplora liefert.
      </p>

      <h2>7. Bark (Ark-Wallet von Second)</h2>
      <p>
        <strong>Bark</strong> ist eine zweite, <strong>optionale</strong> Offchain-Zahlungsschicht auf
        Basis des Ark-Protokolls. Die Bark-Wallet-Software und die Bark-Ark-Server werden von{' '}
        <strong>Second</strong> entwickelt und betrieben, nicht von Bitcoin Codex. Bark ist{' '}
        <strong>standardmäßig deaktiviert</strong>. Sie können es unter{' '}
        <strong>Einstellungen → Funktionen</strong> für <strong>Mainnet</strong> und{' '}
        <strong>Signet</strong> aktivieren; dabei müssen Sie bestätigen, dass die Funktion neu ist und
        Beträge auf dem Mainnet sehr klein bleiben sollten. Wie bei Arkade wird Bitcoin als{' '}
        <strong>VTXOs</strong> gehalten, Bark-Guthaben, -VTXOs und -Historie sind jedoch von Ihrer
        on-chain-Wallet und von Arkade <strong>getrennt</strong>. Bitcoin Codex{' '}
        <strong>verwahrt keine Bark-Guthaben</strong> und <strong>betreibt kein Bark-Backend</strong>:
        Die Bark-Wallet-Bibliothek läuft in Ihrem Browser, und ihre Schlüssel werden auf Ihrem Gerät aus
        der Wiederherstellungsphrase Ihrer Wallet abgeleitet.
      </p>
      <p>
        Ist Bark aktiviert und diese Wallet auf Mainnet oder Signet entsperrt, öffnet die App eine
        Bark-Sitzung und verbindet sich mit <strong>zwei von Second betriebenen Diensten</strong>: dem{' '}
        <strong>Bark-Ark-Server</strong> (<strong>ark.second.tech</strong> auf Mainnet,{' '}
        <strong>ark.signet.2nd.dev</strong> auf Signet) und einem <strong>Block-Explorer-Dienst</strong>,
        den Bark als eigene Chain-Quelle nutzt (<strong>mempool.second.tech</strong> auf Mainnet,{' '}
        <strong>esplora.signet.2nd.dev</strong> auf Signet). Diese Endpunkte sind in der App fest
        hinterlegt und lassen sich in den Einstellungen nicht ändern. Für seine eigenen Chain-Abfragen
        nutzt Bark <strong>nicht</strong> den Esplora-Server, den Sie unter Einstellungen konfiguriert
        haben (Abschnitt 5). Bitcoin Codex <strong>betreibt keinen</strong> dieser Dienste. Die App
        kontaktiert sie nach dem Entsperren, bei manueller Synchronisation, im periodischen
        Synchronisationsintervall (sofern Sie es für Bark aktivieren) sowie wenn Sie mit Bark empfangen,
        versenden, boarden oder exitieren.
      </p>
      <p>
        Anders als Esplora-, Wechselkurs-, Faucet- und Arkade-Traffic wird Bark-Traffic{' '}
        <strong>nicht</strong> über den gehosteten Vercel-Proxy geleitet. Ihr Browser kontaktiert die
        Server von Second <strong>direkt</strong>; <strong>Second kann daher Ihre IP-Adresse</strong>{' '}
        und übliche Verbindungsmetadaten (z. B. TLS und Zeitpunkte) sehen. Vercel sieht diesen Traffic
        nicht. Mit jeder Anfrage an den Ark-Server sendet die App zudem eine{' '}
        <strong>App-Kennung einschließlich der Bitcoin Codex-Version</strong> (<code>bitcoin-codex/</code> gefolgt
        von der Versionsnummer), an der Second erkennt, dass die Anfrage von Bitcoin Codex stammt.
      </p>
      <p>
        Aus Datenschutzsicht kann der Bark-Ark-Server aus dem Protokollverkehr Ihrer Wallet ein{' '}
        <strong>Bark-Aktivitätsprofil</strong> ableiten: etwa Ihre <strong>VTXOs</strong>,{' '}
        <strong>Beträge</strong>, <strong>Zeitpunkte</strong>, beteiligte{' '}
        <strong>Bark-Adressen</strong> (<code>ark1p</code> / <code>tark1p</code>), über die{' '}
        <strong>Mailbox</strong> des Servers empfangene Zahlungen, Bark-zu-Bark-Versendungen und Ihre
        Teilnahme an Batch-Runden. Weil das Boarding aus Ihrer on-chain-Wallet finanziert wird und Exits
        an Ihre aktuelle on-chain-Empfangsadresse zahlen, kann der Server diese Bark-Aktivität außerdem{' '}
        <strong>mit on-chain-Adressen und -Transaktionen Ihrer Wallet verknüpfen</strong>. Die
        Chain-Quelle von Bark sieht zusätzlich, welche Transaktionen und Outputs Bark abfragt oder
        broadcastet. Da Second beide Dienste betreibt, kann es <strong>beide Sichten grundsätzlich
        zusammenführen</strong> und derselben Wallet zuordnen. <strong>TLS</strong> schützt nur den
        Transportweg; Second sieht die entschlüsselten Anfragen, die es verarbeitet.
      </p>
      <p>
        Jedes Bark-VTXO hat ein <strong>Ablaufdatum</strong> und muss vorher erneuert werden. Nach einer
        erfolgreichen Synchronisation kann die App für fällige VTXOs eine{' '}
        <strong>Erneuerungsanfrage</strong> beim Bark-Ark-Server einreichen, der sie in einer späteren
        Batch-Runde verarbeitet. Für Bark gibt es <strong>keinen separaten Delegator-Dienst</strong>:
        Erneuerungen kommen nur voran, solange die Wallet entsperrt ist und synchronisiert. Deshalb zeigt
        die App an, wann Sie die Wallet wieder entsperren sollten.
      </p>
      <p>
        Ein <strong>Notfall-Exit</strong> (unilateraler Exit) bringt VTXOs{' '}
        <strong>ohne Kontakt zum Bark-Ark-Server</strong> zurück on-chain. Die Exit-Transaktionen werden
        über die von Second betriebene Chain-Quelle von Bark gebroadcastet. Die Gebührensätze dafür
        stammen von Ihrem konfigurierten Esplora-Server, und die abschließende Claim-Transaktion wird
        zusätzlich über Ihren konfigurierten Esplora-Server gebroadcastet (Abschnitt 5); beide Betreiber
        können diese Transaktion also sehen.
      </p>
      <p>
        Der Bark-Protokollzustand — VTXOs, Bewegungshistorie, ausstehende Boardings, Versendungen, Exits
        und deren Checkpoints sowie Server-URL, ein Wallet-Fingerprint, der Index des Empfangsschlüssels
        und der Zeitpunkt der letzten erfolgreichen Synchronisation — wird <strong>pro Netzwerk</strong>{' '}
        in Ihrer verschlüsselten Wallet-Nutzlast auf dem Gerät gespeichert. Bark nutzt dafür keine
        separaten Browser-Datenbanken. Er unterliegt denselben{' '}
        <strong>App-Passwort-Verschlüsselungsregeln</strong> wie im Verschlüsselungsabschnitt unten
        beschrieben.
      </p>
      <p>
        Bark bedeutet einen ähnlichen Kompromiss wie Arkade: Sie können{' '}
        <strong>Geschwindigkeit und Komfort</strong> bei Offchain-Zahlungen gewinnen, aber{' '}
        <strong>Second</strong> wird zu einem <strong>vertrauenswürdigen Dritten</strong>, der
        Metadaten über Ihre Bark-Aktivität, Ihre IP-Adresse und die damit verknüpften
        on-chain-Transaktionen sehen kann.
      </p>

      <h2>8. Nostr Wallet Connect (NWC)</h2>
      <p>
        Bitcoin Codex unterstützt Lightning derzeit <strong>ausschließlich über Nostr Wallet Connect
        (NWC)</strong>. NWC ist ein Protokoll, mit dem Sie eine <strong>bereits bestehende</strong>{' '}
        Lightning-Wallet über das Nostr-Netzwerk anbinden; Bitcoin Codex verwahrt keine Lightning-Guthaben
        auf eigenen Servern.
      </p>
      <p>
        Wenn Sie NWC nutzen, können <strong>Metadaten und zur Nutzung erforderliche Inhalte</strong>{' '}
        über <strong>von Ihnen gewählte oder von der verbundenen Wallet vorgegebene Nostr-Relays</strong>{' '}
        sowie den <strong>Betreiber der verbundenen Lightning-Infrastruktur</strong> verarbeitet
        werden. Bitcoin Codex betreibt <strong>weder</strong> eigene Nostr-Relays <strong>noch</strong> ein
        Lightning-Backend für Ihre Zahlungen.
      </p>
      <p>
        Wenn Sie eine <strong>LNURL</strong> bezahlen (<code>lnurl1…</code>, <code>lightning:LNURL…</code>{' '}
        oder <code>lnurlp://…</code>), kontaktiert die App zusätzlich den{' '}
        <strong>HTTPS-Dienst, den diese Adresse benennt</strong>, um eine Lightning-Rechnung zu erhalten,
        und bezahlt diese Rechnung anschließend über NWC. Der Browser fordert diese URL zuerst{' '}
        <strong>direkt</strong> an. Kann der Browser die Anfrage nicht abschließen, versucht die gehostete
        PWA es erneut über <code>/api/lnurl/fetch</code>. Die App stellt zwei solche Anfragen: eine an den
        Empfänger-Endpunkt, danach eine an die Callback-URL, die den <strong>Betrag in Millisatoshi</strong>{' '}
        enthält (und einen Metadaten-Hash, wenn der Empfänger einen geliefert hat). Bei einer direkten
        Anfrage sieht dieser Host Ihre <strong>IP-Adresse</strong> und die URL. Beim gehosteten erneuten
        Versuch sieht <strong>Vercel</strong> Ihre IP-Adresse und die vollständige URL, und der
        LNURL-Host sieht die <strong>Ausgangs-IP von Vercel</strong>, nicht Ihre. Bitcoin Codex betreibt
        den LNURL-Dienst nicht.
      </p>
      <p>
        Die <strong>NWC-Verbindungszeichenfolge</strong> sowie <strong>Schnappschüsse</strong> von
        Salden und Transaktionen, die von dieser externen Lightning-Wallet abgerufen werden, werden
        lokal in der App gespeichert. Sie werden <strong>nur dann im Ruhezustand stark verschlüsselt</strong>,
        wenn Sie ein <strong>App-Passwort</strong> gesetzt haben — im Einklang mit den übrigen
        Ausführungen zur Verschlüsselung in dieser Datenschutzerklärung.
      </p>

      <h2>9. Produktmitteilungen</h2>
      <p>
        Die App prüft beim Start <strong>Sicherheitshinweise</strong> von Bitcoin Codex, außer Sie
        schalten unter <strong>Einstellungen → Features</strong> die Option{' '}
        <strong>Sicherheitshinweise</strong> aus. Solange diese Option eingeschaltet ist, verbindet
        sich Ihr Browser direkt mit den Relays <strong>wss://relay.damus.io</strong>,{' '}
        <strong>wss://nos.lol</strong> und <strong>wss://relay.primal.net</strong> und fragt Notizen
        des fest eingebauten Ankündigungsschlüssels ab. Diese Relays wählt die App. Sie sind{' '}
        <strong>unabhängig</strong> von den Relays, die Sie oder eine angebundene Lightning-Wallet für
        Nostr Wallet Connect vorgeben. Bitcoin Codex betreibt diese Relays nicht.
      </p>
      <p>
        Wenn Sie <strong>Sicherheitshinweise</strong> ausschalten, blendet die App bereits geladene
        Hinweise aus und fragt keine neuen ab. Ihnen können dann Warnungen zu Risiken für diese Wallet
        entgehen. Sind Sicherheitshinweise und Ankündigungen beide aus, kontaktiert die App diese
        Relays nicht.
      </p>
      <p>
        <strong>Ankündigungen</strong> (geplante Änderungen dieser Erklärung, Infrastruktur, künftige
        Funktionen und Ähnliches) lädt die App nur, wenn Sie unter{' '}
        <strong>Einstellungen → Features</strong> die Option <strong>Ankündigungen</strong> einschalten.
        Wenn Sie <strong>Ankündigungen</strong> ausschalten, blendet die App bereits geladene
        Ankündigungen aus und fragt keine neuen ab.
      </p>
      <p>
        Geladene Hinweise und Löschanfragen liegen in der Wallet-SQLite-Datenbank auf Ihrem Gerät, im
        Klartext, weil die Notizen öffentlich sind. Sie bleiben gespeichert, bis Sie die App-Daten
        löschen, zum Beispiel mit <strong>Alle App-Daten löschen</strong> unter{' '}
        <strong>Einstellungen → Sicherheit</strong>.
      </p>
      <p>
        Die Relay-Betreiber können außerhalb des EWR sitzen. Mit ihnen besteht{' '}
        <strong>kein Auftragsverarbeitungsvertrag</strong>. Sie können Ihre IP-Adresse, den Zeitpunkt
        und die Tatsache sehen, dass diese App den Ankündigungsschlüssel abgefragt hat. Bitcoin Codex
        erhält diese Verbindungsdaten nicht, weil der Browser die Relays direkt kontaktiert.
      </p>

      <h2>10. Verschlüsselung sensibler App-Daten</h2>
      <p>
        Kurz gesagt: Ohne von Ihnen gesetztes <strong>App-Passwort</strong> liegen sensible Inhalte
        (z. B. Wiederherstellungsphrase, öffentliche On-Chain-Deskriptoren, Verbindungsdaten zu Lightning,
        Arkade-SDK-Persistenz, Bark-Protokollzustand) auf Ihrem Gerät <strong>nicht</strong> mit der
        beschriebenen starken Verschlüsselung „im Ruhezustand“ geschützt. Der Betreiber{' '}
        <strong>empfiehlt, vor dem Speichern</strong> von Seed, Deskriptoren, einer
        NWC-Verbindungszeichenfolge, Arkade- oder Bark-Wallet-Zustand in der App zunächst{' '}
        <strong>ein App-Passwort zu setzen</strong>.
      </p>
      <p>
        Technisch: die Wiederherstellungsphrase (Seed), öffentliche On-Chain-Deskriptoren,
        NWC-Verbindungszeichenfolgen, Arkade-SDK-Persistenz und Betreiber-Sitzungszustand,
        Bark-Protokollzustand sowie zwischengespeicherte Salden und Transaktionen in der Wallet-Datenbank werden{' '}
        <strong>nur dann im Ruhezustand stark verschlüsselt</strong>, wenn Sie ein{' '}
        <strong>App-Passwort</strong> gesetzt haben. Bis dahin kommt diese starke Verschlüsselung nicht
        zur Anwendung.
      </p>
      <p>
        Die On-Chain-Deskriptoren in dieser verschlüsselten Nutzlast sind{' '}
        <strong>öffentliche Deskriptoren</strong> (erweiterte öffentliche Schlüssel, mit Key Origin
        und Prüfsumme). Sie legen die Adressen fest und erlauben der App, die Chain zu beobachten.
        Ausgeben kann die <strong>Wiederherstellungsphrase</strong>, die in einem <strong>eigenen</strong>{' '}
        Blob verschlüsselt ist, getrennt von der Nutzlast. Die App entschlüsselt diese Phrase nur für
        einen Vorgang, der sie braucht, einschließlich jeder On-Chain-Signatur, und entfernt die
        Signaturschlüssel aus der Wallet, sobald diese Signatur zurückkehrt. Wallets, die noch private Deskriptoren
        gespeichert haben, werden beim nächsten Entsperren einmalig in diese öffentliche Form
        umgeschrieben.
      </p>
      <p>
        Bitcoin Codex bietet zusätzlich einen <strong>Near-Zero-Security-Modus</strong>, in dem sensible
        Inhalte zwar technisch verschlüsselt abgelegt werden, der dafür verwendete Session-Schlüssel
        jedoch mit einem <strong>öffentlich dokumentierten Platzhalter-Passwort</strong> gewrappt ist.
        Dieser Modus bietet daher <strong>keinen wirksamen Schutz im Ruhezustand</strong> und ist nur
        als Einstiegs-/Komfortmodus gedacht (z. B. um die App ohne Passworteingabe auszuprobieren).
        Für echten Schutz ist ein App-Passwort erforderlich; die App bietet hierfür einen geführten
        Upgrade-Weg vom Near-Zero-Modus zu einem echten App-Passwort.
      </p>

      <h2>11. Datensicherungen (Exports)</h2>
      <p>
        Sie können Daten aus der App herunterladen (Export). <strong>Wallet-Exporte</strong> sind
        mit einer <strong>digitalen Signatur</strong> versehen; diese soll gewährleisten, dass der
        Export nicht von Dritten manipuliert wurde und alle exportierten Daten weiterhin exakt ihrem
        ursprünglichen Zustand entsprechen. Die Datei selbst ist <strong>als Ganzes nicht zusätzlich
        verschlüsselt</strong>; einzelne Inhalte können weiterhin im Wallet-Format geschützt sein.
        Die Datei kann Metadaten für Wiederherstellung oder Fehlersuche enthalten.
      </p>
      <p>
        Exporte <strong>weniger sensibler Daten</strong> — etwa simulierter lokaler Blockchain-Daten in
        der App — werden <strong>niemals</strong> digital signiert.
      </p>
      <p>
        Tritt beim Aktualisieren des Wallet-Datenbank-Schemas ein Fehler auf, kann die App
        zusätzlich einen <strong>Migrations-Fehlerbericht</strong> als JSON in einem ZIP
        exportieren. Dieser Bericht enthält technische Diagnosedaten zum Fehler, liegt bis zu
        einem Export oder einer manuellen Löschung lokal im OPFS und ist <strong>nicht</strong>{' '}
        digital signiert. Sie entscheiden selbst, ob und an wen Sie diesen Bericht zur Fehlersuche
        weitergeben (z. B. an den Betreiber).
      </p>
      <p>
        Im <strong>Near-Zero-Security-Modus</strong> bleibt der Wallet-Export gesperrt, bis Sie ein
        App-Passwort setzen. Der Wallet-Import bleibt verfügbar. Neben der Schaltfläche für den
        Wallet-Export steht, dass Exporte ein App-Passwort erfordern. Lab-Exporte und der
        Migrations-Fehlerbericht sind davon nicht betroffen.
      </p>

      <h2>12. Rechtsgrundlagen (Art. 6 DSGVO)</h2>
      <p>
        Soweit personenbezogene Daten verarbeitet werden, stützt sich der Betreiber auf folgende
        Rechtsgrundlagen:
      </p>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>Technische Hosting-Protokolle bei Vercel</strong> (IP-Adressen, Zugriffsdaten u. a.),
          einschließlich der gehosteten Proxy-Routen <code>/api/esplora</code>,{' '}
          <code>/api/fiat-rates</code>, <code>/api/faucet</code>, <code>/api/lnurl</code> und{' '}
          <code>/api/arkade/operator</code>, wenn diese URLs aufgerufen werden:{' '}
          <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> (berechtigtes Interesse an einem sicheren und
          stabilen Hosting sowie an der für die Browser-App erforderlichen technischen
          Weiterleitung). Die Verarbeitung erfolgt im Auftrag des Betreibers zur Erbringung des
          Hostings.
        </li>
        <li>
          <strong>Speicherung der Sprachpräferenz im localStorage</strong> (Schlüssel{' '}
          <code>bitcoin-codex.legalLocale</code>): <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> (berechtigtes
          Interesse an einer komfortablen Nutzererfahrung; Komfortfunktion ohne Tracking- oder
          Profiling-Zweck).
        </li>
        <li>
          <strong>Lokale Speicherung von Wallet-Daten, Lab-Daten, Library-Daten (Lesezeichen/Historie)
          und Anwendungseinstellungen (in der <code>settings</code>-Tabelle innerhalb der
          Wallet-SQLite-Datenbank) im OPFS</strong>: <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> (berechtigtes
          Interesse an der Bereitstellung einer funktionsfähigen Bitcoin-Lernplattform) in Verbindung
          mit <strong>§ 25 Abs. 2 Nr. 2 TDDDG</strong> (soweit die Speicherung unbedingt erforderlich
          ist, um den vom Nutzer gewünschten Dienst zu erbringen).
        </li>
        <li>
          <strong>Verbindungen zu Esplora (einschließlich eines optionalen Fallback-Endpunkts, wenn Sie
          Use fallback einschalten), positiv gelisteten Fiat-Spot-Ticker-Diensten (sofern Sie
          Fiat-Nennung auf dem Mainnet nutzen), positiv gelisteten Test-Faucets, Arkade-Betreibern (sofern
          Sie Arkade aktivieren und nutzen), optionalen VTXO-Delegatoren (sofern in Ihrem Build
          konfiguriert), dem Bark-Ark-Server und der Bark-Chain-Quelle von Second (sofern Sie Bark
          aktivieren und nutzen), Nostr Wallet Connect und LNURL-pay-HTTPS-Hosts (sofern Sie eine LNURL
          bezahlen)</strong>:{' '}
          <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> (berechtigtes Interesse an der
          Funktionsfähigkeit der gewünschten Wallet-, Lab-, optionalen Arkade- und Bark- sowie
          Lightning-Funktionen).
        </li>
        <li>
          <strong>Produktmitteilungen</strong> (Sicherheitshinweise beim Start, außer Sie schalten sie
          unter Einstellungen → Features aus; Ankündigungen nur, wenn Sie sie dort einschalten):{' '}
          <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> (berechtigtes Interesse, Sie vor Risiken für die
          Wallet zu warnen und, wenn Sie Ankündigungen einschalten, weitere Produktnotizen zu laden). Die
          lokale Speicherung der Hinweise fällt unter die oben genannte OPFS-Speicherung.
        </li>
        <li>
          <strong>E-Mail-Korrespondenz mit dem Verantwortlichen</strong> (z. B. Datenschutzanfragen):{' '}
          <strong>Art. 6 Abs. 1 lit. f DSGVO</strong> (berechtigtes Interesse an der Bearbeitung des
          Anliegens).
        </li>
      </ul>

      <h2>13. Empfänger und Empfängerkategorien</h2>
      <p>
        Über Bitcoin Codex als Verantwortlichen hinaus können personenbezogene Daten — abhängig von Ihrer
        Nutzung der Website und der App — von folgenden Kategorien von Empfängern verarbeitet werden:
      </p>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>Hosting-Anbieter:</strong> <strong>Vercel Inc.</strong> (USA) sowie die dort
          genutzten Infrastrukturanbieter, im Zusammenhang mit der Auslieferung der Website und der
          App — einschließlich der technischen Verarbeitung von HTTP-Anfragen, die durch die oben
          genannten Proxy-Routen <code>/api/esplora</code>, <code>/api/fiat-rates</code>,{' '}
          <code>/api/faucet</code>, <code>/api/lnurl</code> und <code>/api/arkade/operator</code> der
          gehosteten PWA laufen.
        </li>
        <li>
          <strong>Esplora-Betreiber:</strong> der Betreiber des in den{' '}
          <strong>Einstellungen</strong> konfigurierten Esplora-Endpunkts und — wenn{' '}
          <strong>Use fallback</strong> auf Mainnet, Testnet oder Signet eingeschaltet ist — der
          Betreiber dieses zweiten Endpunkts, im Zusammenhang mit den von Ihnen ausgelösten Konto-,
          Transaktions-, Gebührenschätzungs- und Broadcast-Abfragen (ob Ihr Browser direkt oder über den
          Same-Origin-Proxy für positiv gelistete Basis-URLs darauf zugreift). Der voreingestellte
          Fallback-Host ist <strong>Blockstream</strong>.
        </li>
        <li>
          <strong>Betreiber des Fiat-Spot-Ticker-Dienstes:</strong> sofern Sie auf dem{' '}
          <strong>Mainnet</strong> <strong>Fiat-Nennung</strong> nutzen, der Betreiber der öffentlichen
          Ticker-API, die Sie unter <strong>Einstellungen</strong> wählen (<strong>Kraken</strong>,{' '}
          <strong>CoinGecko</strong> oder <strong>Blockchain.com</strong>), im Zusammenhang mit diesen
          Preisabfragen (Ihr Browser ruft <code>/api/fiat-rates/…</code> unter derselben Origin auf; die
          gehostete Auslieferung leitet an den jeweiligen Anbieter weiter).
        </li>
        <li>
          <strong>Betreiber öffentlicher Test-Faucets:</strong> der Betreiber der jeweiligen Faucet-Site,
          die Sie in Testnetzen nutzen, im Zusammenhang mit diesen Anfragen (direkt oder über den
          gehosteten Proxy <code>/api/faucet</code>).
        </li>
        <li>
          <strong>Arkade-Betreiber:</strong> der Arkade-Betreiber des von Ihnen genutzten Netzwerks
          (Standard-öffentliche Betreiber oder konfigurierte Alternative), im Zusammenhang mit von Ihnen
          ausgelöster Arkade-Synchronisation, -Versendung, -Boarding, -Erneuerung und -Exits (ob Ihr
          Browser direkt oder über den Same-Origin-Proxy der gehosteten App darauf zugreift).
        </li>
        <li>
          <strong>VTXO-Delegator-Betreiber (optional):</strong> nur wenn in dem von Ihnen genutzten Build
          eine Delegator-URL konfiguriert ist; in Standard- und aktueller Produktionslage ist dies{' '}
          <strong>nicht</strong> Bitcoin Codex.
        </li>
        <li>
          <strong>Second (Bark):</strong> der Betreiber des Bark-Ark-Servers und des
          Block-Explorer-Dienstes, den Bark als Chain-Quelle nutzt, für das von Ihnen genutzte Netzwerk,
          im Zusammenhang mit von Ihnen ausgelöster Bark-Synchronisation, -Mailbox, -Versendung,
          -Boarding, -Erneuerung, -Exits und -Notfall-Exits (Ihr Browser greift direkt und nicht über den
          gehosteten Proxy darauf zu).
        </li>
        <li>
          <strong>Nostr-Relays und Lightning-Betreiber (NWC):</strong> die von Ihnen gewählten oder
          von Ihrer angebundenen Lightning-Wallet vorgegebenen Nostr-Relays sowie der Betreiber der
          verbundenen Lightning-Infrastruktur, im Zusammenhang mit NWC-Zahlungen und -Benachrichtigungen.
        </li>
        <li>
          <strong>LNURL-pay-Host:</strong> wenn Sie eine LNURL bezahlen (<code>lnurl1…</code>,{' '}
          <code>lightning:LNURL…</code> oder <code>lnurlp://…</code>), der Betreiber der HTTPS-Adresse,
          die die LNURL benennt, und der Callback-URL, die diese Adresse zurückgibt, im Zusammenhang mit
          dem Auflösen der Rechnung. Ihr Browser kontaktiert diesen Host direkt, außer die direkte
          Anfrage schlägt fehl; dann leitet der gehostete Proxy <code>/api/lnurl</code> sie weiter.
        </li>
        <li>
          <strong>Nostr-Relays für Produktmitteilungen:</strong> die Betreiber von{' '}
          <strong>wss://relay.damus.io</strong>, <strong>wss://nos.lol</strong> und{' '}
          <strong>wss://relay.primal.net</strong>, die die App direkt kontaktiert, um Sicherheitshinweise
          zu laden, außer Sie schalten Sicherheitshinweise unter Einstellungen → Features aus, und
          Ankündigungen nur, wenn Sie diese einschalten.
        </li>
        <li>
          <strong>E-Mail-Anbieter</strong> des Verantwortlichen (derzeit{' '}
          <strong>Proton AG</strong>, Schweiz), im Zusammenhang mit der von Ihnen initiierten
          E-Mail-Korrespondenz.
        </li>
      </ul>
      <p>
        Eine Veräußerung personenbezogener Daten findet nicht statt; eine Weitergabe an Dritte
        erfolgt nicht über das hinaus, was zur Erfüllung der oben genannten Zwecke erforderlich ist.
      </p>

      <h2>14. Datenkategorien und Speicherdauer</h2>
      <p>
        <strong>Kategorien:</strong> können insbesondere umfassen: technische Verbindungs- und
        Zugriffsdaten beim Hosting (Vercel); Sprachpräferenz (lokal im Browser); Wallet-Daten lokal
        (u. a. die Wiederherstellungsphrase, öffentliche On-Chain-Deskriptoren, Transaktions- und Kontostandsinformationen, sofern
        von Ihnen angelegt oder abgerufen); optional Lesezeichen und Lese-Historie der Library-Artikel
        (lokal in der Wallet-Datenbank); NWC-Verbindungsdaten und zwischengespeicherte
        Lightning-Informationen lokal; Arkade-SDK-Persistenz und zwischengespeicherte Arkade-Salden/-Transaktionen
        lokal; Bark-Protokollzustand (VTXOs, Bewegungshistorie, ausstehende Aktionen und Exits) lokal;
        kurzlebige UI-Präferenzen (z. B. Banner-Ausblendungen) im <code>sessionStorage</code> des
        Browsers; optional ein lokal in OPFS abgelegter Migrations-Fehlerbericht (nur wenn eine
        Schema-Migration fehlgeschlagen ist); Daten, die im Rahmen der von Ihnen ausgelösten Anfragen an
        Esplora (einschließlich <strong><code>/fee-estimates</code></strong>-Aufrufen bei On-Chain-Versendung
        und eines zweiten Esplora-Endpunkts, wenn Use fallback eingeschaltet ist),
        positiv gelistete öffentliche Fiat-Spot-Ticker-APIs, sofern Sie Fiat-Nennung auf dem Mainnet nutzen,
        öffentliche Test-Faucets, Arkade-Betreiber und optionale VTXO-Delegatoren, die Bark-Dienste von
        Second (einschließlich Ihrer IP-Adresse und der Bitcoin Codex-App-Kennung),
        NWC-/Lightning-Dritte sowie LNURL-pay-HTTPS-Hosts (einschließlich des Callback-Betrags, wenn Sie
        eine LNURL bezahlen) sichtbar oder verarbeitet werden; Verbindungsdaten, die die oben genannten
        Produktmitteilungs-Relays bei der Abfrage des Ankündigungsschlüssels sehen (einschließlich Ihrer
        IP-Adresse); lokal gespeicherte Produktmitteilungen in der Wallet-SQLite-Datenbank; HTTP-Metadaten, die Vercel bei Nutzung der
        Proxy-Pfade <code>/api/esplora</code>, <code>/api/fiat-rates</code>, <code>/api/faucet</code>,{' '}
        <code>/api/lnurl</code> oder <code>/api/arkade/operator</code> der gehosteten App verarbeitet; sowie
        Kontaktdaten in einer
        E-Mail-Korrespondenz mit dem Verantwortlichen.
      </p>
      <p>
        <strong>Speicherdauer:</strong> Hosting- und Sicherheitsprotokolle bei Vercel richten sich
        nach den Aufbewahrungs- und Löschfristen des Anbieters — auf dem Hobby-Plan in der Regel
        wenige Stunden bis maximal wenige Tage, je nach Art des Logs (maßgeblich ist die jeweils
        aktuelle{' '}
        <a
          href="https://vercel.com/legal/privacy-policy"
          className="text-link underline underline-offset-4"
          target="_blank"
          rel="noopener noreferrer"
        >
          Vercel Privacy Policy
        </a>
        ). Daten, die nur lokal in Ihrem Browser bzw. auf Ihrem Gerät gespeichert werden, bleiben
        gespeichert, bis Sie sie löschen (z. B. App- oder Website-Daten des Browsers entfernen,
        App-Daten der PWA löschen). Von Ihnen heruntergeladene Exportdateien unterliegen Ihrer
        eigenen Verantwortung; Bitcoin Codex hat darauf nach dem Download keinen Zugriff. Inhalte einer
        E-Mail-Korrespondenz löscht der Betreiber, sobald sie für die Bearbeitung Ihres Anliegens nicht mehr
        erforderlich sind, vorbehaltlich gesetzlicher Aufbewahrungspflichten.
      </p>

      <h2>15. Drittlandübermittlung (insbesondere USA / Vercel)</h2>
      <p>
        Die Nutzung von Vercel kann eine <strong>Übermittlung personenbezogener Daten in die USA</strong>{' '}
        beinhalten. Vercel ist nach eigenen Angaben unter dem{' '}
        <strong>EU-US Data Privacy Framework (DPF) zertifiziert</strong> (Stand der Prüfung: April
        2026); dies soll eine angemessene Garantie für derartige Übermittlungen darstellen.
        Ergänzend können je nach Sachverhalt <strong>Standardvertragsklauseln</strong> der
        EU-Kommission und weitere Maßnahmen eine Rolle spielen. Einzelheiten entnehmen Sie bitte der
        aktuellen{' '}
        <a
          href="https://vercel.com/legal/privacy-policy"
          className="text-link underline underline-offset-4"
          target="_blank"
          rel="noopener noreferrer"
        >
          Vercel Privacy Policy
        </a>{' '}
        und den Vertragsunterlagen von Vercel.
      </p>
      <p>
        Die Relays für Produktmitteilungen können ebenfalls außerhalb des EWR liegen, auch in den USA.
        Für diese direkten Browser-Verbindungen besteht kein Angemessenheitsbeschluss, den Bitcoin Codex
        für den einzelnen Relay-Betreiber abgeschlossen hat, und kein Vertrag über Standardvertragsklauseln.
        Die Übermittlung folgt daraus, dass Ihr Browser die in Abschnitt 9 genannten Relays selbst aufruft.
      </p>

      <h2>16. Keine automatisierte Entscheidungsfindung</h2>
      <p>
        Eine <strong>automatisierte Entscheidungsfindung</strong> einschließlich Profiling mit
        rechtlicher Wirkung oder ähnlich erheblicher Beeinträchtigung im Sinne von{' '}
        <strong>Art. 22 DSGVO</strong> findet nicht statt.
      </p>

      <h2>17. Beschwerderecht</h2>
      <p>
        Sie haben das Recht, sich bei einer <strong>Aufsichtsbehörde</strong> über die Verarbeitung
        personenbezogener Daten zu beschweren, insbesondere in dem Mitgliedstaat Ihres gewöhnlichen
        Aufenthaltsorts, Ihres Arbeitsplatzes oder des Orts des mutmaßlichen Verstoßes. In Deutschland
        ist hierfür beispielsweise die für Ihr Bundesland zuständige Datenschutzaufsicht zuständig.
      </p>

      <h2>18. Ihre Rechte</h2>
      <p>
        Soweit personenbezogene Daten verarbeitet werden, stehen Ihnen die in der DSGVO vorgesehenen
        Rechte grundsätzlich zu, insbesondere:
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Auskunft</strong> (Art. 15 DSGVO),
        </li>
        <li>
          <strong>Berichtigung</strong> (Art. 16 DSGVO),
        </li>
        <li>
          <strong>Löschung</strong> („Recht auf Vergessenwerden“, Art. 17 DSGVO),
        </li>
        <li>
          <strong>Einschränkung der Verarbeitung</strong> (Art. 18 DSGVO),
        </li>
        <li>
          <strong>Widerspruch</strong> gegen die Verarbeitung (Art. 21 DSGVO),
        </li>
        <li>
          <strong>Datenübertragbarkeit</strong> (Art. 20 DSGVO),
        </li>
        <li>
          <strong>Widerruf einer Einwilligung</strong> jederzeit mit Wirkung für die Zukunft, sofern
          eine Verarbeitung auf Ihrer Einwilligung beruht (<strong>Art. 7 Abs. 3 DSGVO</strong>);
          die Rechtmäßigkeit der bis zum Widerruf erfolgten Verarbeitung bleibt unberührt.
        </li>
      </ul>
      <p>
        Viele Verarbeitungsvorgänge in dieser App erfolgen jedoch lokal auf Ihrem Gerät — dort können
        Sie Daten oft am direktesten löschen (z. B. App-Daten im Browser entfernen), was auch die
        lokalen Daten von Bitcoin Codex betreffen kann. Wenn Sie diese App-Daten gezielt löschen möchten, ist
        die Nutzung von <strong>Alle App-Daten löschen</strong> unter{' '}
        <strong>Einstellungen → Sicherheit</strong> <strong>ausdrücklich empfohlen</strong>: Damit
        werden die lokalen Wallet- und Lab-SQLite-Datenbanken nach ausdrücklicher Bestätigung
        entfernt, ohne sich allein auf die globalen Website-Daten-Steuerungen des Browsers zu
        verlassen.
      </p>
      <p>
        Zur Ausübung Ihrer Rechte im Zusammenhang mit Verarbeitungen, die Bitcoin Codex als
        Verantwortlicher steuert, können Sie sich an die oben genannten Kontaktdaten wenden. Bei
        rein lokaler Verarbeitung auf Ihrem Gerät ist eine Löschung häufig durch Entfernen der
        App-Daten oder der gesamten Website-Daten im Browser möglich.
      </p>

      <h2>19. Stand und Änderungen dieser Datenschutzerklärung</h2>
      <p>
        <strong>Stand:</strong> Dezember 2026.
      </p>
      <p>
        Der Betreiber behält sich vor, diese Datenschutzerklärung anzupassen, wenn sich technische oder
        rechtliche Rahmenbedingungen ändern. Die jeweils aktuelle Version finden Sie unter der
        URL dieser Seite (z. B. <strong>/privacy</strong> in der App bzw. unter der öffentlich
        erreichbaren Entsprechung auf der Landing Page). Über <strong>wesentliche Änderungen</strong>{' '}
        informiert der Betreiber nach Möglichkeit, z. B. über diese Website oder das öffentliche
        Projekt-Repository (z. B. GitHub). In der App zeigt ein Hinweis die jeweils aktuelle Fassung,
        bis Sie ihn schließen oder die Zusammenfassung der Änderungen öffnen.
      </p>
      <p>
        Da <strong>Schlüssel und die zentrale Wallet-Logik</strong> <strong>nur auf Ihrem Gerät</strong>{' '}
        laufen (die gehostete Infrastruktur beschränkt sich auf statische Auslieferung und die oben
        beschriebenen schlanken HTTP-Proxys für Esplora, Wechselkurse, Faucets, LNURL-pay und
        Arkade-Betreiber),
        haben Sie in der Regel die{' '}
        <strong>maximale Kontrolle über Ihre lokalen Daten</strong>: Sie können jederzeit die lokal
        gespeicherten Daten der App im Browser entfernen und damit die beschriebene lokale
        Verarbeitung beenden. Das Leeren der Website-Daten im Browser ist ein
        dafür möglicher Weg; für einen gezielten Reset der App-Datenbanken wird die Schaltfläche{' '}
        <strong>Alle App-Daten löschen</strong> unter <strong>Einstellungen → Sicherheit</strong>{' '}
        <strong>nachdrücklich empfohlen</strong>.
      </p>
    </>
  )
}
