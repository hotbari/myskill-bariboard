import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SkillReport, Status } from "../api";

const getReport = vi.fn();
const archiveSkill = vi.fn();
const restoreArchive = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getReport: (s: string | null) => getReport(s),
      archiveSkill: (p: string) => archiveSkill(p),
      restoreArchive: (id: string) => restoreArchive(id),
      pollIntentAnalyses: async () => [],
    },
  };
});

import SkillList from "./SkillList";
import { ToastProvider } from "../ui/Toast";

const status: Status = {
  claudeDirFound: true, claudeDir: "C:\\c", lastIngest: "2026-12-11T00:00:00.000Z", firstRecord: "2026-10-01T08:24:00.000Z",
  parseErrors: 0, ingestFailedFiles: 0, pluginsWarning: false, extraDirs: [], judgeInstalled: false, intentInstalled: true, deepLinkRegistered: true,
};

const report: SkillReport = {
  rows: [
    { invokeName: "deep", source: "personal", description: "무거운 작업", hasFrontmatter: true,
      locations: [{ path: "C:\\c\\skills\\deep\\SKILL.md", archivable: true }], callsUser: 3, callsModel: 1, lastUsed: "2026-12-01T00:00:00.000Z" },
    { invokeName: "idle", source: "personal", description: "안 쓰는 스킬", hasFrontmatter: true,
      locations: [{ path: "C:\\c\\skills\\idle\\SKILL.md", archivable: true }], callsUser: 0, callsModel: 0, lastUsed: null },
    { invokeName: "superpowers:brainstorming", source: "plugin", description: "설계", hasFrontmatter: true,
      locations: [{ path: "C:\\p\\SKILL.md", archivable: false }], callsUser: 0, callsModel: 0, lastUsed: null },
  ],
  unknown: [{ invokeName: "deleted-skill", calls: 2, lastUsed: "2026-11-01T00:00:00.000Z" }],
};

beforeEach(() => {
  getReport.mockReset().mockResolvedValue(report);
  archiveSkill.mockReset().mockResolvedValue("id-1");
  restoreArchive.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

test("shows rows, the record start date and unknown skills", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  expect(await screen.findByText("deep")).toBeTruthy();
  expect(screen.getByText("idle")).toBeTruthy();
  expect(screen.getByText(/2026-10-01 이후 기록 기준/)).toBeTruthy();
  expect(screen.getByText("deleted-skill")).toBeTruthy();
  expect(getReport).toHaveBeenCalledWith(null);
});

test("zero-call filter hides used skills", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.click(screen.getByLabelText("선택한 기간 호출 0회만"));
  expect(screen.queryByText("deep")).toBeNull();
  expect(screen.getByText("idle")).toBeTruthy();
});

test("source filter keeps only the chosen source", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.click(screen.getByRole("button", { name: /^플러그인/ }));
  expect(screen.queryByText("deep")).toBeNull();
  expect(screen.getByText("superpowers:brainstorming")).toBeTruthy();
});

test("changing the period reloads with a cutoff date", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.change(screen.getByLabelText("기간"), { target: { value: "30" } });
  await vi.waitFor(() => expect(getReport.mock.calls.length).toBeGreaterThan(1));
  await screen.findByText("deep");
  const since = getReport.mock.calls[getReport.mock.calls.length - 1][0] as string;
  const days = (Date.now() - new Date(since).getTime()) / 86_400_000;
  expect(Math.round(days)).toBe(30);
});

test("archive icon is aria-disabled for plugin skills and calls archive for personal ones", async () => {
  const onChanged = vi.fn();
  render(
    <ToastProvider>
      <SkillList status={status} version={0} onChanged={onChanged} />
    </ToastProvider>,
  );
  await screen.findByText("deep");
  const buttons = screen.getAllByRole("button", { name: /보관$/ });
  expect(buttons.map((b) => b.getAttribute("aria-disabled"))).toEqual([null, null, "true"]);
  fireEvent.click(buttons[2]);
  expect(await screen.findByText("플러그인 스킬은 플러그인 단위로만 끌 수 있습니다")).toBeTruthy();
  expect(archiveSkill).not.toHaveBeenCalled();
  fireEvent.click(buttons[1]);
  await vi.waitFor(() => expect(archiveSkill).toHaveBeenCalledWith("C:\\c\\skills\\idle\\SKILL.md"));
  await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
});

test("archive failure shows the error text", async () => {
  archiveSkill.mockRejectedValue("옮기지 못했습니다");
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.click(screen.getByRole("button", { name: "deep 보관" }));
  expect(await screen.findByText(/옮기지 못했습니다/)).toBeTruthy();
});

const names = () => screen.getAllByRole("button", { pressed: false }).map((b) => b.textContent).filter((t) => ["deep", "idle", "superpowers:brainstorming"].includes(t ?? ""));

test("search filters by name or description", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.change(screen.getByLabelText("이름·설명 검색"), { target: { value: "안 쓰는" } });
  expect(screen.queryByText("deep")).toBeNull();
  expect(screen.getByText("idle")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("이름·설명 검색"), { target: { value: "zzz" } });
  expect(screen.getByText("조건에 맞는 스킬이 없습니다")).toBeTruthy();
});

test("sorts by call count first and flips the order from the column header", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  expect(names()[0]).toBe("deep");
  fireEvent.click(screen.getByRole("button", { name: "이름" }));
  expect(names()).toEqual(["deep", "idle", "superpowers:brainstorming"]);
  fireEvent.click(screen.getByRole("button", { name: "이름" }));
  expect(names()).toEqual(["superpowers:brainstorming", "idle", "deep"]);
});

test("selecting a skill opens its detail panel with the full description", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "deep" }));
  const panel = screen.getByLabelText("deep 상세");
  expect(panel.textContent).toContain("총 4회 (사용자 3회, Claude 1회)");
  fireEvent.click(screen.getByRole("button", { name: "상세 닫기" }));
  expect(screen.queryByLabelText("deep 상세")).toBeNull();
});

test("archiving shows a toast whose undo restores the skill", async () => {
  const onChanged = vi.fn();
  render(
    <ToastProvider>
      <SkillList status={status} version={0} onChanged={onChanged} />
    </ToastProvider>,
  );
  await screen.findByText("deep");
  fireEvent.click(screen.getByRole("button", { name: "deep 보관" }));
  const undo = await screen.findByRole("button", { name: "실행 취소" });
  expect(archiveSkill).toHaveBeenCalled();
  fireEvent.click(undo);
  await vi.waitFor(() => expect(restoreArchive).toHaveBeenCalledWith("id-1"));
  expect(onChanged).toHaveBeenCalledTimes(2);
});

function manyRows(n: number): SkillReport {
  return {
    rows: Array.from({ length: n }, (_, i) => ({
      invokeName: `skill-${String(i + 1).padStart(3, "0")}`, source: "personal" as const, description: "d", hasFrontmatter: true,
      locations: [{ path: `C:\\c\\skills\\s${i}\\SKILL.md`, archivable: true }], callsUser: 0, callsModel: 0, lastUsed: null,
    })),
    unknown: [],
  };
}

test("shows 25 rows per page with a count footer and page buttons", async () => {
  getReport.mockResolvedValue(manyRows(60));
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("skill-001");
  expect(screen.getByText("표시 1–25 / 60개")).toBeTruthy();
  expect(screen.getByRole("button", { name: "skill-025" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "skill-026" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "3쪽" }));
  expect(screen.getByText("표시 51–60 / 60개")).toBeTruthy();
  expect(screen.getByRole("button", { name: "skill-060" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "다음 쪽" }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.change(screen.getByLabelText("이름·설명 검색"), { target: { value: "skill-00" } });
  expect(screen.getByText("표시 1–9 / 9개")).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "쪽 이동" })).toBeNull();
});

test("source tabs show the number of skills per source", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  expect(screen.getByRole("button", { name: "전체 3" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "개인 2" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "플러그인 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "개인 2" }));
  expect(screen.getByRole("button", { name: "개인 2" }).getAttribute("aria-pressed")).toBe("true");
});

test("a skill present in several places opens the detail to pick which one to archive", async () => {
  getReport.mockResolvedValue({
    rows: [{ invokeName: "dup", source: "project", description: "x", hasFrontmatter: true, callsUser: 1, callsModel: 0, lastUsed: null,
      locations: [{ path: "C:\\a\\dup", archivable: true }, { path: "C:\\b\\dup", archivable: true }] }],
    unknown: [],
  });
  render(
    <ToastProvider>
      <SkillList status={status} version={0} onChanged={() => {}} />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "dup 보관" }));
  expect(archiveSkill).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "C:\\b\\dup 보관" }));
  await vi.waitFor(() => expect(archiveSkill).toHaveBeenCalledWith("C:\\b\\dup"));
});

test("the detail panel includes the intent analysis section for the selected skill", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "deep" }));
  expect(await screen.findByRole("button", { name: "Claude Code로 분석 요청" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "상세 닫기" }));
  expect(screen.queryByRole("button", { name: "Claude Code로 분석 요청" })).toBeNull();
});
