/** Minimal brand glyphs for contact links (lucide-react no longer ships brand icons). */

type P = { className?: string };

export function FacebookIcon({ className }: P) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M13.5 21v-8h2.7l.4-3.1h-3.1V7.9c0-.9.25-1.5 1.55-1.5h1.65V3.6c-.3-.04-1.3-.12-2.45-.12-2.4 0-4.05 1.47-4.05 4.17v2.25H7.5V13h2.7v8h3.3z" />
    </svg>
  );
}

export function InstagramIcon({ className }: P) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
      <circle cx="12" cy="12" r="3.8" />
      <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function TikTokIcon({ className }: P) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M16.6 3c.35 1.9 1.5 3.1 3.4 3.3v3c-1.3.02-2.5-.35-3.6-1.05v5.9c0 3.75-2.5 5.85-5.5 5.85-2.9 0-4.9-2.05-4.9-4.75 0-2.8 2.15-4.7 5.05-4.7.3 0 .7.03 1 .1v3.1a2.4 2.4 0 0 0-.85-.14c-1.25 0-2.1.85-2.1 2 0 1.2.9 2 2.05 2 1.4 0 2.35-1 2.35-2.75V3h3.1z" />
    </svg>
  );
}
