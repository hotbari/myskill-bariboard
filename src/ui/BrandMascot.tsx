import { useEffect, useRef, useState } from "react";
import { Mascot } from "./icons";

/** 마스코트가 마우스 포인터 쪽을 바라본다. 움직임 줄이기 설정이면 정면을 본다. */
export default function BrandMascot({ size = 32 }: { size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const dist = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, dist / 220);
        setLook({ x: (dx / dist) * k, y: (dy / dist) * k });
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <span ref={ref} className="brand-mascot">
      <Mascot size={size} look={look} />
    </span>
  );
}
