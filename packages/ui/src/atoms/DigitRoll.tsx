import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export function DigitRoll({
  value,
  className,
}: {
  value: number | string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const str = String(value);

  if (reduced) {
    return <span className={className}>{str}</span>;
  }

  return (
    <span className={`inline-flex overflow-hidden ${className ?? ''}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={str}
          initial={{ y: -10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 10, opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="inline-block"
        >
          {str}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
