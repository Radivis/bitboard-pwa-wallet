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
              <h3 className="mb-4 font-retro text-lg uppercase tracking-widest text-matrix">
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
                    className="group cursor-pointer overflow-hidden border border-white/10 bg-gray-900 p-0 text-left rounded-none"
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
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-matrix/20 opacity-0 transition-opacity group-hover:opacity-100">
                        <Badge className="rounded-none bg-matrix font-retro text-black">
                          VIEW_FULLSCREEN
                        </Badge>
                      </div>
                    </div>
                    <span className="block border-t border-white/10 px-2 py-2 font-mono text-[11px] uppercase tracking-wide text-gray-400">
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
          className="max-w-none w-auto h-auto p-0 bg-transparent border-none flex items-center justify-center sm:max-w-none"
        >
          <DialogTitle className="sr-only">
            {selectedShot ? `${selectedShot.label} screenshot` : 'Screenshot preview'}
          </DialogTitle>
          <div className="relative group flex items-center justify-center">
            <img
              src={selectedImage || undefined}
              alt={selectedShot?.alt ?? 'Full preview'}
              className="max-w-[95vw] max-h-[95vh] object-contain border border-matrix/50 shadow-[0_0_50px_rgba(0,255,65,0.4)]"
            />
            <button
              type="button"
              onClick={() => onSelectedImageChange(null)}
              className="absolute top-4 right-4 bg-matrix text-black p-2 rounded-none hover:bg-matrix/80 transition-colors z-50"
              aria-label="Close screenshot preview"
            >
              <X size={24} />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
