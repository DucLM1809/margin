import type { DeviceKind } from "@margin/core";

/** A line drawing of a phone, a tablet or a computer; decorative, so the name beside it says which. */
export function DeviceIcon({ kind, size = 20 }: { kind: DeviceKind; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <DeviceShape kind={kind} />
    </svg>
  );
}

function DeviceShape({ kind }: { kind: DeviceKind }) {
  switch (kind) {
    case "phone":
      return (
        <>
          <rect x="7" y="3" width="10" height="18" rx="2" />
          <path d="M11 18h2" />
        </>
      );
    case "tablet":
      return (
        <>
          <rect x="4.5" y="3" width="15" height="18" rx="2" />
          <path d="M11 18h2" />
        </>
      );
    case "computer":
      return (
        <>
          <rect x="4" y="5" width="16" height="11" rx="1.5" />
          <path d="M2 19h20" />
        </>
      );
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}
