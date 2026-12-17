import {
  BookOpen,
  FlaskConical,
  Signpost,
  Lightbulb,
  Zap,
  Smartphone,
  Key,
  Sailboat,
  Helicopter,
  Code,
  Shield,
  Gauge,
} from 'lucide-react';
import { Section } from '@/components/Section';
import { Card, CardContent } from '@/components/ui/card';

export function FeaturesSection() {
  return (
    <Section id="features" title="Features">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          {
            title: 'The Library',
            desc: 'A curated repository of knowledge. Master the fundamentals of cryptography and decentralized finance around Bitcoin.',
            icon: BookOpen,
          },
          {
            title: 'The Lab',
            desc: 'A cryptographically correct blockchain sandbox. Experiment with transactions without risking real funds.',
            icon: FlaskConical,
          },
          {
            title: 'Guides',
            desc: 'Practical step by step guides for getting started in the Bitcoin space.',
            icon: Signpost,
          },
          {
            title: 'Infomode',
            desc: 'Get quick help on parts of the app by simply tapping them, yielding direct explanation in a popup.',
            icon: Lightbulb,
          },
          {
            title: 'Lightning Connected',
            desc: 'Lightning Network integration via NWC for near-instant, low-fee global transactions.',
            icon: Zap,
          },
          {
            title: 'Web to Mobile',
            desc: "Start on the web, then 'Add to Home Screen' for handling Bitcoin Codex like an installed app with basic offline functionality.",
            icon: Smartphone,
          },
          {
            title: 'Self-Custodial',
            desc: 'Your keys, your coins. Your private data or seed phrases only live in your browser / app.',
            icon: Key,
          },
          {
            title: 'Ark',
            desc: 'Bleeding edge layer 2 protocols like Arkade and Bark allow for free transfers in their ecosystems, while emergency exits allow reclaiming coins, even if their servers go down!',
            icon: Sailboat,
          },
          {
            title: 'Visual Emergency Exits',
            desc: "See what's really going on when moving coins from Arkade or Bark to the blockchain during emergency exits on the unique visual control center.",
            icon: Helicopter,
          },
          {
            title: 'Open Source',
            desc: 'Fully transparent code. Auditable by anyone, anywhere, at any time.',
            icon: Code,
          },
          {
            title: 'State of the Art Security',
            desc: 'Your private data is protected with modern, widely trusted cryptography (AES-256-GCM + Argon2id). Sensitive crypto operations are handled by isolated web workers.',
            icon: Shield,
          },
          {
            title: 'Seriously fast Tech',
            desc: 'Encryption and cryptographic operations are performed by dedicated TypeScript and Rust->WASM web workers - keeping the app snappy and secure.',
            icon: Gauge,
          },
        ].map((feature, i) => (
          <Card
            key={i}
            className="bg-white/5 border-white/10 hover:border-bitcoin/50 transition-colors group"
          >
            <CardContent className="p-6">
              <div className="flex items-center gap-4 mb-4">
                <feature.icon
                  className="text-bitcoin group-hover:scale-110 transition-transform shrink-0"
                  size={24}
                />
                <h3 className="text-2xl font-bold uppercase tracking-tight text-gray-500">{feature.title}</h3>
              </div>
              <p className="text-base text-gray-400 leading-relaxed">{feature.desc}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </Section>
  );
}
