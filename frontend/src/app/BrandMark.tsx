export default function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="18" cy="18" r="14" stroke="var(--accent)" strokeWidth="2.2" />
      <path
        d="M18 4c-4.3 4-6.5 8.7-6.5 14S13.7 28 18 32M18 4c4.3 4 6.5 8.7 6.5 14S22.3 28 18 32M5.2 12.5h25.6M4 23.5h28"
        stroke="var(--accent)"
        strokeOpacity=".42"
        strokeWidth="1.5"
      />
      <path
        d="M3.5 18h8.2l3.1-6 5.2 12 3.2-6h9.3"
        stroke="var(--amber)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
