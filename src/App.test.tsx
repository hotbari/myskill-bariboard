import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Status } from "./api";

const status: Status = {
  claudeDirFound: true, claudeDir: "C:\\c", lastIngest: null, firstRecord: null,
  parseErrors: 0, ingestFailedFiles: 0, pluginsWarning: false, extraDirs: [], judgeInstalled: false, intentInstalled: true, deepLinkRegistered: true,
};

vi.mock("./api", async (original) => {
  const actual = await original<typeof import("./api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      refresh: async () => status,
      getStatus: async () => status,
      getReport: async () => ({ rows: [], unknown: [] }),
      getOverlaps: async () => [],
      listArchives: async () => [],
      listArtifacts: async () => [],
      pollJudgements: async () => [],
    },
  };
});

import App from "./App";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const app = (c: HTMLElement) => c.querySelector(".app") as HTMLElement;

test("icon rail switches screens in one click", async () => {
  render(<App />);
  expect(await screen.findByRole("heading", { name: "스킬 목록" })).toBeTruthy();
  const rail = within(screen.getByRole("navigation", { name: "화면" }));
  fireEvent.click(rail.getByRole("button", { name: "보관함" }));
  expect(await screen.findByRole("heading", { name: "보관함" })).toBeTruthy();
});

test("MENU tab opens the board, Escape closes it and focus returns to the tab", async () => {
  const { container } = render(<App />);
  const tab = await screen.findByRole("button", { name: "메뉴 열기" });
  expect(app(container).dataset.menu).toBe("closed");
  expect(tab.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(tab);
  expect(app(container).dataset.menu).toBe("open");
  expect(tab.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement?.textContent).toContain("스킬 목록");

  fireEvent.keyDown(document, { key: "Escape" });
  expect(app(container).dataset.menu).toBe("closed");
  expect(document.activeElement).toBe(tab);
});

test("choosing a board item changes the screen and closes the menu", async () => {
  const { container } = render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "메뉴 열기" }));
  const board = container.querySelector(".board") as HTMLElement;
  const item = Array.from(board.querySelectorAll("button")).find((b) => b.textContent?.includes("유사 스킬 그룹"))!;
  fireEvent.click(item);
  expect(app(container).dataset.menu).toBe("closed");
  expect(await screen.findByRole("heading", { name: "유사 스킬 그룹" })).toBeTruthy();
});

test("results screen is reachable from the icon rail", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "스킬 목록" });
  const rail = within(screen.getByRole("navigation", { name: "화면" }));
  fireEvent.click(rail.getByRole("button", { name: "결과물" }));
  expect(await screen.findByRole("heading", { name: "결과물" })).toBeTruthy();
});
