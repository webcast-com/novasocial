"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Film, ShieldAlert } from "lucide-react";
import { AGE_CONFIRM_EVENT, AGE_KEY } from "@/lib/eporner/constants";

export function useAgeConfirmation() {
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    const syncConsent = () => {
      try {
        setConfirmed(window.localStorage.getItem(AGE_KEY) === "1");
      } catch {
        setConfirmed(false);
      }
    };
    const onAgeEvent = (event: Event) => {
      const confirmed = (event as CustomEvent<{ confirmed?: boolean }>).detail?.confirmed;
      if (typeof confirmed === "boolean") setConfirmed(confirmed);
      else syncConsent();
    };
    // Read consent only after hydration, then listen for consent changes in this tab or another one.
    syncConsent();
    window.addEventListener(AGE_CONFIRM_EVENT, onAgeEvent);
    window.addEventListener("storage", syncConsent);
    return () => {
      window.removeEventListener(AGE_CONFIRM_EVENT, onAgeEvent);
      window.removeEventListener("storage", syncConsent);
    };
  }, []);
  return [confirmed, setConfirmed] as const;
}

export function AgeConfirmationPrompt({ className = "" }: { className?: string }) {
  const [confirmed, setConfirmed] = useAgeConfirmation();
  if (confirmed) return null;
  const confirm = () => {
    try {
      window.localStorage.setItem(AGE_KEY, "1");
    } catch {
      // Consent still applies for this view if browser storage is unavailable.
    }
    setConfirmed(true);
    window.dispatchEvent(new CustomEvent(AGE_CONFIRM_EVENT, { detail: { confirmed: true } }));
  };
  return (
    <div className={`flex flex-col gap-3 rounded-2xl border border-rose-500/20 bg-rose-950/20 p-4 sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
        <div><p className="text-sm font-extrabold text-rose-100">18+ area</p><p className="mt-1 text-xs text-slate-400">Titles and performer details are visible. Confirm your age to show video previews and load players.</p></div>
      </div>
      <button onClick={confirm} className="shrink-0 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white transition hover:bg-rose-500">I am 18+ — continue</button>
    </div>
  );
}

export function AgeGatedThumbnail({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  const [confirmed] = useAgeConfirmation();
  return (
    <div className={`relative overflow-hidden bg-slate-900 ${className}`}>
      {confirmed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-slate-600" aria-label="Video preview hidden until age confirmation">
          <Film className="h-8 w-8" />
        </span>
      )}
    </div>
  );
}

/**
 * A small image primitive for performer cards and galleries. Unlike a plain
 * <img>, this component does not create an image request before consent and
 * replaces a broken remote image with the supplied fallback.
 */
export function AgeGatedImage({
  src,
  alt,
  className = "",
  fallback,
}: {
  src: string;
  alt: string;
  className?: string;
  fallback?: ReactNode;
}) {
  const [confirmed] = useAgeConfirmation();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!confirmed || !src || failedSrc === src) {
    return <>
      {fallback ?? <span className="flex h-full w-full items-center justify-center text-slate-600" aria-label="Image hidden until age confirmation">
        <Film className="h-6 w-6" />
      </span>}
    </>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailedSrc(src)}
    />
  );
}

export function AgeGatedPlayer({ playerUrl, title }: { playerUrl?: string; title: string }) {
  const [confirmed, setConfirmed] = useAgeConfirmation();
  const confirmAge = () => {
    try {
      window.localStorage.setItem(AGE_KEY, "1");
    } catch {
      // Consent still applies for this page view if browser storage is disabled.
    }
    setConfirmed(true);
    window.dispatchEvent(new CustomEvent(AGE_CONFIRM_EVENT, { detail: { confirmed: true } }));
  };

  if (!playerUrl) {
    return <p className="rounded-2xl border border-slate-700 bg-slate-900/60 p-5 text-sm text-slate-400">No embedded player is available for this listing. Use the attributed source link below.</p>;
  }

  if (!confirmed) {
    return (
      <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-slate-950 px-5 text-center">
        <ShieldAlert className="h-8 w-8 text-rose-300" />
        <div>
          <p className="text-sm font-bold text-slate-100">18+ playback confirmation required</p>
          <p className="mt-1 text-xs text-slate-400">The embedded player will not load until you confirm your age.</p>
        </div>
        <button onClick={confirmAge} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white transition hover:bg-rose-500">I am 18+ — load player</button>
      </div>
    );
  }

  return (
    <iframe
      src={playerUrl}
      title={title}
      className="absolute inset-0 h-full w-full"
      allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
