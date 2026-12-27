import { domMax } from "framer-motion";

// Kept in a separate chunk so animation, gesture, drag and layout support do
// not delay the initial Next.js shell. LazyMotion loads this after mount.
export default domMax;
