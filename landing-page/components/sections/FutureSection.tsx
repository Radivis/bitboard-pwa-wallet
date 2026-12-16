import { HardDrive, Dog, Smartphone, Languages, ShieldCheck, LayersPlus } from 'lucide-react';
import { Section } from '@/components/Section';
import { Card, CardContent } from '@/components/ui/card';

export function FutureSection() {
  return (
    <Section id="future" title="The Future">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          {
            title: 'Connecting Hardware Wallets',
            desc: 'Even with top security, online wallets are inherently at risk. Secure your coins by moving them to a hardware wallet and using Bitcoin Codex as bridge to the blockchain.',
            icon: HardDrive,
          },
          {
            title: 'Lightning via Bark',
            desc: 'Get connected to Lightning after minimal setup via Bark. No more dependency on external Lightning wallets.',
            icon: Dog,
          },
          {
            title: 'Layer 2 Simulator',
            desc: 'Explore how Bitcoin layer 2 works with a minimal simulated Arkade server. The base layer for that is the simulated blockchain in the Lab.',
            icon: LayersPlus,
          },
          {
            title: 'In Mobile App Stores',
            desc: "Bitcoin Codex as mobile app you can get from a store",
            icon: Smartphone,
          },
          {
            title: 'Multilingual',
            desc: "Browse the Libary in multiple languages and use the app in your language",
            icon: Languages,
          },
          {
            title: 'Audited Security',
            desc: "Proper third party security audits",
            icon: ShieldCheck,
          }

        ].map((item, i) => (
          <Card
            key={i}
            className="bg-bitcoin/5 border-bitcoin/10 hover:border-bitcoin/50 transition-colors group"
          >
            <CardContent className="p-6">
              <div className="flex items-center gap-4 mb-4">
                <item.icon
                  className="text-bitcoin group-hover:scale-110 transition-transform shrink-0"
                  size={24}
                />
                <h3 className="text-2xl font-bold uppercase tracking-tight text-bitcoin/82">{item.title}</h3>
              </div>
              {/* 72% of #F7931A on black is about 5:1. Titles stay one step brighter. */}
              <p className="text-base text-bitcoin/72 leading-relaxed">{item.desc}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </Section>
  );
}
