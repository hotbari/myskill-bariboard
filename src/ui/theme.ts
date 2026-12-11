import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
const KEY = "skill-dashboard.theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function load(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function resolve(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system") return choice;
  return window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

/** 값이 바뀔 때만 적용한다. 바꾸는 한 프레임 동안은 색 전환을 꺼서 모든 색이 한꺼번에 번지지 않게 한다. */
function apply(theme: "light" | "dark") {
  const root = document.documentElement;
  if (root.getAttribute("data-theme") === theme) return;
  root.setAttribute("data-theme-switching", "");
  root.setAttribute("data-theme", theme);
  void root.offsetHeight; // 스타일을 한 번 확정한 뒤 전환을 다시 켠다
  requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-theme-switching")));
}

/** 시스템 → 라이트 → 다크 순으로 돌아가며 바꾼다. 선택은 이 PC의 앱 안에만 저장한다. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(load);

  useEffect(() => {
    apply(resolve(choice));
    try {
      if (choice === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
    } catch {
      /* 저장소를 쓸 수 없어도 화면은 그대로 동작한다 */
    }
    if (choice !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia(DARK_QUERY);
    const onChange = () => apply(resolve("system"));
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [choice]);

  const next = useCallback(() => {
    setChoice((c) => (c === "system" ? "light" : c === "light" ? "dark" : "system"));
  }, []);

  return { choice, next };
}
