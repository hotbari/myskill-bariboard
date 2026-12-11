import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
const KEY = "skill-dashboard.theme";

function load(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}

/** 시스템 → 라이트 → 다크 순으로 돌아가며 바꾼다. 선택은 이 PC의 앱 안에만 저장한다. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(load);

  useEffect(() => {
    apply(choice);
    try {
      if (choice === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
    } catch {
      /* 저장소를 쓸 수 없어도 화면은 그대로 동작한다 */
    }
  }, [choice]);

  const next = useCallback(() => {
    setChoice((c) => (c === "system" ? "light" : c === "light" ? "dark" : "system"));
  }, []);

  return { choice, next };
}
