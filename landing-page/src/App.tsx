import React, { useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { MatrixBackground } from '@/components/MatrixBackground';
import { RetroMarquee } from '@/components/RetroMarquee';
import {
  AboutSection,
  FeaturesSection,
  FutureSection,
  GetStartedSection,
  HeroSection,
  InterfaceSection,
  SiteFooter,
  StorySection,
} from '@/components/sections';
import { landingAppOrigin } from './landing-app-origin';
import { landingPageLink } from './landing-page-links';

export default function App() {
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [dropSpeedPercent, setDropSpeedPercent] = useState(50);
  const prefersReducedMotion = useReducedMotion();
  const appUrl = landingAppOrigin(window.location.hostname);
  const githubUrl = landingPageLink('githubRepository');
  const changelogUrl = landingPageLink('changelog');
  const blogUrl = landingPageLink('blog');
  const websiteUrl = landingPageLink('website');
  return (
    <div className="min-h-screen text-white font-sans selection:bg-matrix selection:text-black relative overflow-x-hidden">
      <MatrixBackground
        reducedMotion={prefersReducedMotion ?? false}
        speedPercent={dropSpeedPercent}
      />

      <div className="relative z-10">
        <RetroMarquee
          text="BITCOIN CODEX • THE INTERACTIVE BITCOIN LEARNING APP • BITCOIN • ARKADE • BARK • LIGHTNING • EDUCATIONAL • CONTEXTUAL INFORMATION • GUIDES • WEB + MOBILE INSTALLABLE • SELF-CUSTODIAL • OPEN SOURCE • BLOCKCHAIN SIMULATOR"
          reducedMotion={prefersReducedMotion ?? false}
        />

        <HeroSection appUrl={appUrl} prefersReducedMotion={prefersReducedMotion} />

        <AboutSection />

        <GetStartedSection appUrl={appUrl} />

        <FeaturesSection />

        <FutureSection />

        <InterfaceSection
          prefersReducedMotion={prefersReducedMotion}
          selectedImage={selectedImage}
          onSelectedImageChange={setSelectedImage}
        />

        <StorySection />

        <SiteFooter
          githubUrl={githubUrl}
          changelogUrl={changelogUrl}
          websiteUrl={websiteUrl}
          blogUrl={blogUrl}
        />
      </div>

      {prefersReducedMotion ? null : (
        <div className="fixed bottom-6 right-6 z-40 w-48 rounded-[20px] border-bitcoin/40 bg-bitcoin/5 ring-1 ring-foreground/10 px-4 py-3 text-bitcoin">
          <label
            htmlFor="matrix-drop-speed"
            className="block text-base font-mono tracking-widest"
          >
            drop speed
          </label>
          <input
            id="matrix-drop-speed"
            type="range"
            min={0}
            max={200}
            step={1}
            value={dropSpeedPercent}
            onChange={(event) => setDropSpeedPercent(Number(event.target.value))}
            className="mt-2 w-full accent-bitcoin"
          />
          <p className="mt-1 text-center font-mono text-base">{dropSpeedPercent}%</p>
        </div>
      )}
    </div>
  );
}
