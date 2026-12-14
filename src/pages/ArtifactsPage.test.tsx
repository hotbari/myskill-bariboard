import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ArtifactRow } from "../api";

const listArtifacts = vi.fn();
const revealArtifact = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, listArtifacts: () => listArtifacts(), revealArtifact: (p: string) => revealArtifact(p) } };
});

import ArtifactsPage from "./ArtifactsPage";
import { ToastProvider } from "../ui/Toast";

const row = (over: Partial<ArtifactRow> = {}): ArtifactRow => ({
  invokeName: "deep", path: "C:\\work\\a.md", fileName: "a.md", folder: "C:\\work",
  writes: 1, edits: 0, lastTs: "2026-12-10T01:00:00.000Z", exists: true, ...over,
});
const view = () => render(<ToastProvider><ArtifactsPage version={0} /></ToastProvider>);
const rowOf = (name: string) => screen.getByText(name).closest("[role=row]") as HTMLElement;

beforeEach(() => {
  listArtifacts.mockReset().mockResolvedValue([]);
  revealArtifact.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

test("shows an empty state when nothing was collected", async () => {
  view();
  expect(await screen.findByText("아직 모인 결과물이 없습니다")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

test("shows Write and Edit counts as separate badges and hides a zero count", async () => {
  listArtifacts.mockResolvedValue([row({ fileName: "both.md", writes: 3, edits: 12 }), row({ fileName: "edit-only.md", path: "C:\\work\\e.md", writes: 0, edits: 2 })]);
  view();
  await screen.findByText("both.md");
  const both = within(rowOf("both.md"));
  expect(both.getByText("Write 3")).toBeTruthy();
  expect(both.getByText("Edit 12")).toBeTruthy();
  const editOnly = within(rowOf("edit-only.md"));
  expect(editOnly.getByText("Edit 2")).toBeTruthy();
  expect(editOnly.queryByText(/^Write/)).toBeNull();
});

test("kind filter separates files with Write from Edit-only files", async () => {
  listArtifacts.mockResolvedValue([
    row({ fileName: "a.md", path: "C:\\w\\a.md", writes: 2, edits: 0 }),
    row({ fileName: "b.md", path: "C:\\w\\b.md", writes: 1, edits: 4 }),
    row({ fileName: "c.md", path: "C:\\w\\c.md", writes: 0, edits: 5 }),
  ]);
  view();
  await screen.findByText("a.md");
  fireEvent.click(screen.getByRole("button", { name: /^Write 있음/ }));
  expect(screen.queryByText("c.md")).toBeNull();
  expect(screen.getByText("a.md")).toBeTruthy();
  expect(screen.getByText("b.md")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Edit만/ }));
  expect(screen.getByText("c.md")).toBeTruthy();
  expect(screen.queryByText("a.md")).toBeNull();
  expect(screen.queryByText("b.md")).toBeNull();
});

test("skill filter and name search narrow the list", async () => {
  listArtifacts.mockResolvedValue([
    row({ invokeName: "deep", fileName: "보고서.md", path: "C:\\w\\보고서.md" }),
    row({ invokeName: "work", fileName: "memo.md", path: "C:\\w\\memo.md" }),
  ]);
  view();
  await screen.findByText("보고서.md");
  fireEvent.change(screen.getByLabelText("스킬"), { target: { value: "work" } });
  expect(screen.queryByText("보고서.md")).toBeNull();
  expect(screen.getByText("memo.md")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("스킬"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("파일 이름·폴더 검색"), { target: { value: "보고" } });
  expect(screen.getByText("보고서.md")).toBeTruthy();
  expect(screen.queryByText("memo.md")).toBeNull();
});

test("marks files that no longer exist", async () => {
  listArtifacts.mockResolvedValue([row({ fileName: "gone.md", exists: false }), row({ fileName: "here.md", path: "C:\\work\\h.md", exists: true })]);
  view();
  await screen.findByText("gone.md");
  expect(within(rowOf("gone.md")).getByText("삭제됨")).toBeTruthy();
  expect(within(rowOf("here.md")).getByText("있음")).toBeTruthy();
});

test("reveal button asks the backend to open the recorded path and reports a failure", async () => {
  listArtifacts.mockResolvedValue([row()]);
  view();
  fireEvent.click(await screen.findByRole("button", { name: "a.md 위치 보기" }));
  await vi.waitFor(() => expect(revealArtifact).toHaveBeenCalledWith("C:\\work\\a.md"));
  revealArtifact.mockRejectedValue("파일과 폴더가 모두 없습니다");
  fireEvent.click(screen.getByRole("button", { name: "a.md 위치 보기" }));
  expect(await screen.findByText(/위치를 열지 못했습니다: 파일과 폴더가 모두 없습니다/)).toBeTruthy();
});

test("copy button copies the full path, and says so when copying is unavailable", async () => {
  listArtifacts.mockResolvedValue([row()]);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  view();
  fireEvent.click(await screen.findByRole("button", { name: "a.md 경로 복사" }));
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("C:\\work\\a.md"));
  expect(await screen.findByText("경로를 복사했습니다")).toBeTruthy();
  writeText.mockRejectedValue(new Error("denied"));
  fireEvent.click(screen.getByRole("button", { name: "a.md 경로 복사" }));
  expect(await screen.findByText(/경로를 복사하지 못했습니다/)).toBeTruthy();
});

test("pages 25 files at a time", async () => {
  listArtifacts.mockResolvedValue(Array.from({ length: 30 }, (_, i) => row({ fileName: `f-${String(i + 1).padStart(2, "0")}.md`, path: `C:\\work\\f${i}.md` })));
  view();
  expect(await screen.findByText("표시 1–25 / 30개")).toBeTruthy();
  expect(screen.queryByText("f-26.md")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2쪽" }));
  expect(screen.getByText("f-26.md")).toBeTruthy();
});

test("explains that attribution is an estimate and what Write and Edit mean", async () => {
  listArtifacts.mockResolvedValue([row()]);
  view();
  await screen.findByText("a.md");
  expect(screen.getByText(/추정한 것/)).toBeTruthy();
  expect(screen.getByText(/Write는 파일을 새로 쓴 것/)).toBeTruthy();
});
