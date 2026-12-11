import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ArchiveEntry } from "../api";

const listArchives = vi.fn();
const restoreArchive = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, listArchives: () => listArchives(), restoreArchive: (id: string) => restoreArchive(id) } };
});

import ArchivePage from "./ArchivePage";
import { ToastProvider } from "../ui/Toast";

const entry = (i: number): ArchiveEntry => ({
  id: `id-${i}`, invokeName: `old-${String(i).padStart(2, "0")}`, originalPath: `C:/skills/old-${i}`,
  archivedAt: "2026-12-01T00:00:00.000Z", restoredAt: null,
});

beforeEach(() => {
  listArchives.mockReset().mockResolvedValue([]);
  restoreArchive.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

test("shows an empty state when nothing is archived", async () => {
  render(<ArchivePage version={0} onChanged={() => {}} />);
  expect(await screen.findByText("보관한 스킬이 없습니다")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

test("restore icon restores that entry and reports it", async () => {
  listArchives.mockResolvedValue([entry(1), entry(2)]);
  const onChanged = vi.fn();
  render(
    <ToastProvider>
      <ArchivePage version={0} onChanged={onChanged} />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "old-02 복원" }));
  await vi.waitFor(() => expect(restoreArchive).toHaveBeenCalledWith("id-2"));
  expect(await screen.findByText(/old-02 복원 완료/)).toBeTruthy();
  expect(onChanged).toHaveBeenCalled();
});

test("a failed restore keeps the entry and shows the reason", async () => {
  listArchives.mockResolvedValue([entry(1)]);
  restoreArchive.mockRejectedValue("같은 이름의 폴더가 이미 있습니다");
  render(
    <ToastProvider>
      <ArchivePage version={0} onChanged={() => {}} />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "old-01 복원" }));
  expect((await screen.findAllByText(/같은 이름의 폴더가 이미 있습니다/)).length).toBeGreaterThan(0);
  expect(screen.getByText("old-01")).toBeTruthy();
});

test("pages archived skills 25 at a time", async () => {
  listArchives.mockResolvedValue(Array.from({ length: 30 }, (_, i) => entry(i + 1)));
  render(<ArchivePage version={0} onChanged={() => {}} />);
  expect(await screen.findByText("표시 1–25 / 30개")).toBeTruthy();
  expect(screen.queryByText("old-26")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2쪽" }));
  expect(screen.getByText("표시 26–30 / 30개")).toBeTruthy();
  expect(screen.getByText("old-26")).toBeTruthy();
});
