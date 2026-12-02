/**
 * The customer-service symbol: a person wearing a headset with a microphone in front of the mouth. Drawn here (a plain filled shape in the
 * current text colour, so it follows the light and the dark theme). The apps draw the same idea with their own icon set.
 */
export default function SupportIcon({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" data-testid="support-icon">
      <path d="M4.9 11a7.1 7.1 0 0 1 14.2 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="2.8" y="9.1" width="3" height="5.2" rx="1.4" />
      <rect x="18.2" y="9.1" width="3" height="5.2" rx="1.4" />
      <path d="M19.7 14.3v.6a2.05 2.05 0 0 1-2.05 2.05H15.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="12.2" y="15.9" width="3.4" height="2.1" rx="1.05" />
      <circle cx="12" cy="10.2" r="3" />
      <path d="M6 23c0-2.9 2.6-4.4 6-4.4s6 1.5 6 4.4z" />
    </svg>
  );
}
