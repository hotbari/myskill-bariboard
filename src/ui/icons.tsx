import type { ReactNode } from "react";

/** 이 앱 전용 아이콘. 24칸 격자, 두께 2.4의 둥근 선으로 통일한다. */
interface IconProps {
  size?: number;
  className?: string;
}

function Svg({ size = 18, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

const Dot = ({ cx, cy, r = 1.3 }: { cx: number; cy: number; r?: number }) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;

export const IconList = (p: IconProps) => (
  <Svg {...p}>
    <Dot cx={5} cy={7} />
    <Dot cx={5} cy={12} />
    <Dot cx={5} cy={17} />
    <path d="M10 7h10M10 12h10M10 17h6.5" />
  </Svg>
);

export const IconLayers = (p: IconProps) => (
  <Svg {...p}>
    <rect x={3} y={3} width={12} height={12} rx={4} />
    <rect x={9} y={9} width={12} height={12} rx={4} fill="currentColor" fillOpacity={0.22} />
  </Svg>
);

export const IconArchive = (p: IconProps) => (
  <Svg {...p}>
    <rect x={3} y={4} width={18} height={5} rx={2} />
    <path d="M5 9v8a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9M10 13h4" />
  </Svg>
);

export const IconSliders = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 8h16M4 16h16" />
    <circle cx={9} cy={8} r={2.4} fill="currentColor" fillOpacity={0.25} />
    <circle cx={15} cy={16} r={2.4} fill="currentColor" fillOpacity={0.25} />
  </Svg>
);

export const IconRefresh = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4.5V11h-6.5" />
  </Svg>
);

export const IconSun = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={4} />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
  </Svg>
);

export const IconMoon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />
  </Svg>
);

export const IconMonitor = (p: IconProps) => (
  <Svg {...p}>
    <rect x={3} y={4} width={18} height={12} rx={3} />
    <path d="M9 20h6M12 16v4" />
  </Svg>
);

export const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={11} cy={11} r={6.5} />
    <path d="m16 16 4.5 4.5" />
  </Svg>
);

export const IconX = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 6 12 12M18 6 6 18" />
  </Svg>
);

export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);

export const IconChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9 6 6 6-6 6" />
  </Svg>
);

export const IconArrowUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Svg>
);

export const IconArrowDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Svg>
);

export const IconUpDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />
  </Svg>
);

export const IconUndo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
  </Svg>
);

export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
  </Svg>
);

export const IconFolderPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v5M9.5 13.5h5" />
  </Svg>
);

export const IconFolder = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
);

export const IconCopy = (p: IconProps) => (
  <Svg {...p}>
    <rect x={9} y={9} width={11} height={11} rx={2} />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Svg>
);

export const IconFile = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5" />
  </Svg>
);

export const IconAlert = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={9} />
    <path d="M12 7.5v5" />
    <Dot cx={12} cy={16.2} r={1.2} />
  </Svg>
);

export const IconCircleCheck = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={9} />
    <path d="m8 12.5 3 3 5-6" />
  </Svg>
);

export const IconTriangleAlert = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4 21 19.5a1 1 0 0 1-.9 1.5H3.9a1 1 0 0 1-.9-1.5z" />
    <path d="M12 10v4" />
    <Dot cx={12} cy={17.2} r={1.1} />
  </Svg>
);

export const IconEye = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx={12} cy={12} r={2.8} fill="currentColor" fillOpacity={0.25} />
  </Svg>
);

export type MascotMood = "smile" | "oops" | "sleepy";

interface MascotProps {
  size?: number;
  className?: string;
  mood?: MascotMood;
  /** 눈동자가 바라보는 방향. 각 축 -1 ~ 1. */
  look?: { x: number; y: number };
}

/** 앱 마스코트. 안테나 달린 둥근 얼굴이며, 눈동자가 look 쪽으로 움직인다. */
export function Mascot({ size = 32, className, mood = "smile", look = { x: 0, y: 0 } }: MascotProps) {
  const px = look.x * 1.2;
  const py = look.y * 1.2;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={className}>
      <path d="M16 6.5V3.2" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
      <circle cx={16} cy={2.6} r={1.9} fill="currentColor" />
      <rect x={3} y={6.5} width={26} height={21.5} rx={9.5} fill="var(--mascot-body, var(--accent))" />
      {mood === "sleepy" ? (
        <>
          <path d="M9 16.2q2.5 2 5 0M18 16.2q2.5 2 5 0" stroke="var(--mascot-face, var(--on-accent))" strokeWidth={1.8} strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <circle cx={11.4} cy={16} r={3.3} fill="var(--mascot-eye, #fff)" />
          <circle cx={20.6} cy={16} r={3.3} fill="var(--mascot-eye, #fff)" />
          <circle cx={11.4 + px} cy={16 + py} r={1.7} fill="var(--mascot-pupil, #0f172a)" />
          <circle cx={20.6 + px} cy={16 + py} r={1.7} fill="var(--mascot-pupil, #0f172a)" />
        </>
      )}
      {mood === "oops" ? (
        <ellipse cx={16} cy={22.6} rx={1.8} ry={2.1} fill="var(--mascot-face, var(--on-accent))" />
      ) : (
        <path d="M12 21.4q4 3.4 8 0" stroke="var(--mascot-face, var(--on-accent))" strokeWidth={1.9} strokeLinecap="round" fill="none" />
      )}
      <circle cx={7.6} cy={20.6} r={1.6} fill="var(--mascot-cheek, #fda4af)" opacity={0.7} />
      <circle cx={24.4} cy={20.6} r={1.6} fill="var(--mascot-cheek, #fda4af)" opacity={0.7} />
    </svg>
  );
}
