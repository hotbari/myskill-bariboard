import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useTheme } from "./theme";

function Probe() {
  const t = useTheme();
  return <button onClick={t.next}>{t.choice}</button>;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});
afterEach(cleanup);

test("cycles system, light, dark and writes a single data-theme value", () => {
  render(<Probe />);
  const root = document.documentElement;
  expect(screen.getByRole("button").textContent).toBe("system");
  expect(root.getAttribute("data-theme")).toBe("light"); // jsdom has no dark preference

  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("button").textContent).toBe("light");
  expect(localStorage.getItem("skill-dashboard.theme")).toBe("light");

  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("button").textContent).toBe("dark");
  expect(root.getAttribute("data-theme")).toBe("dark");
  expect(localStorage.getItem("skill-dashboard.theme")).toBe("dark");

  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("button").textContent).toBe("system");
  expect(localStorage.getItem("skill-dashboard.theme")).toBeNull();
});

test("restores a saved choice on start", () => {
  localStorage.setItem("skill-dashboard.theme", "dark");
  render(<Probe />);
  expect(screen.getByRole("button").textContent).toBe("dark");
  expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
});
