import React from 'react';
import { motion } from 'motion/react';

const DEFAULT_SECTION_PLATE_CLASS =
  'bg-black/40 backdrop-blur-[2px]';

interface SectionProps {
  title?: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
  /** Overrides the default dark readability plate behind section content */
  plateClassName?: string;
  /** Overrides the default content width (`max-w-4xl`) */
  widthClassName?: string;
}

export const Section: React.FC<SectionProps> = ({
  title,
  children,
  className = '',
  id,
  plateClassName = DEFAULT_SECTION_PLATE_CLASS,
  widthClassName = 'max-w-4xl',
}) => {
  return (
    <section id={id} className={`py-16 px-6 ${widthClassName} mx-auto relative ${className}`}>
      {/* Subtle background plate for readability */}
      <div className={`absolute inset-0 -z-10 rounded-3xl ${plateClassName}`} />
      
      {title && (
        <motion.h2
          initial={{ opacity: 0, x: -20 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true }}
          className="text-3xl md:text-4xl font-bold mb-8 flex items-center gap-4"
        >
          <span className="text-bitcoin font-mono">#</span>
          <span className="uppercase tracking-tighter">{title}</span>
          <div className="h-px bg-bitcoin/30 flex-1" />
        </motion.h2>
      )}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ delay: 0.2 }}
      >
        {children}
      </motion.div>
    </section>
  );
};
