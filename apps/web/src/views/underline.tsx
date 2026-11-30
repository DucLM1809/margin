/** The hand-drawn orange stroke under headings. */
export function Underline({ width }: { width: number }) {
  return (
    <svg aria-hidden="true" width={width} height="10" viewBox={`0 0 ${width} 10`}>
      <path
        d={`M2 7 C ${width * 0.26} 2, ${width * 0.62} 2, ${width - 3} 5`}
        fill="none"
        stroke="var(--orange)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
