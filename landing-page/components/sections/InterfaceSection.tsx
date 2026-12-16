import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { Section } from '@/components/Section';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { findLandingScreenshot, LANDING_SCREENSHOT_GROUPS } from './interface-screenshots';

interface InterfaceSectionProps {
  prefersReducedMotion: boolean | null;
  selectedImage: string | null;
  onSelectedImageChange: (path: string | null) => void;
}

export function InterfaceSection({
  prefersReducedMotion,
  selectedImage,
  onSelectedImageChange,
}: InterfaceSectionProps) {
  const selectedShot = findLandingScreenshot(selectedImage);

  return (
    <>
      <Section id="screenshots" title="Interface" widthClassName="max-w-6xl">
        <div className="flex flex-col gap-12">
          {LANDING_SCREENSHOT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-4 font-retro text-lg uppercase tracking-widest text-bitcoin">
                {group.title}
              </h3>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {group.shots.map((shot, index) => (
                  <motion.button
                    key={shot.src}
                    type="button"
                    whileHover={
                      prefersReducedMotion
                        ? undefined
                        : { scale: 1.05, rotate: index % 2 === 0 ? 1 : -1 }
                    }
                    onClick={() => onSelectedImageChange(shot.src)}
                    className="group cursor-pointer overflow-hidden border border-white/10 bg-gray-900 p-0 text-left rounded-[32px]"
                    aria-label={`Open ${shot.label} screenshot full screen`}
                  >
                    <div className="relative aspect-[3/4] overflow-hidden">
                      <img
                        src={shot.src}
                        alt={shot.alt}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-all duration-500 group-hover:grayscale-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-bitcoin/20 opacity-0 transition-opacity group-hover:opacity-100">
                        <Badge className="bg-bitcoin font-retro text-black">VIEW_FULLSCREEN</Badge>
                      </div>
                    </div>
                    <span className="block border-t border-bitcoin/50 bg-bitcoin/10 px-2 py-2 text-center font-mono text-[11px] uppercase tracking-wide text-bitcoin">
                      {shot.label}
                    </span>
                  </motion.button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Dialog open={!!selectedImage} onOpenChange={(open) => !open && onSelectedImageChange(null)}>
        <DialogContent
          showCloseButton={false}
          className="inset-0 top-0 right-0 bottom-0 left-0 h-auto w-auto max-w-none translate-none gap-0 overflow-hidden rounded-none bg-transparent p-0 ring-0 sm:max-w-none md:inset-auto md:top-1/2 md:right-auto md:bottom-auto md:left-1/2 md:h-auto md:w-auto md:-translate-x-1/2 md:-translate-y-1/2 md:overflow-visible"
        >
          <DialogTitle className="sr-only">
            {selectedShot ? `${selectedShot.label} screenshot` : 'Screenshot preview'}
          </DialogTitle>
          <div className="absolute inset-0 overflow-auto overscroll-contain md:static md:overflow-visible">
            <img
              src={selectedImage || undefined}
              alt={selectedShot?.alt ?? 'Full preview'}
              className="h-auto w-max max-w-none rounded-[32px] border border-bitcoin shadow-[0_0_50px_rgba(247,147,26,0.4)] md:max-h-[95vh] md:w-auto md:max-w-[95vw] md:object-contain"
            />
          </div>
          <button
            type="button"
            onClick={() => onSelectedImageChange(null)}
            className="fixed top-4 right-4 z-50 bg-bitcoin p-2 text-black rounded-[20px] hover:bg-bitcoin/80 transition-colors md:absolute"
            aria-label="Close screenshot preview"
          >
            <X size={24} />
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}
