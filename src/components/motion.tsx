"use client";

import { AnimatePresence, LazyMotion, m } from "framer-motion";
import type { ReactNode } from "react";

// `m` is the minimal motion component. Load the complete feature set only
// after the shell has rendered; the app uses layoutId as well as fades, exits,
// and hover/tap gestures, so domMax is required to preserve those behaviors.
const loadFeatures = () => import("./motion-features").then((module) => module.default);

export { AnimatePresence, m as motion };

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      {children}
    </LazyMotion>
  );
}
