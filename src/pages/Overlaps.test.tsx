import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Judgement, Status } from "../api";

const getOverlaps = vi.fn();
const getReport = vi.fn();
const pollJudgements = vi.fn();
const installJudge = vi.fn();
const requestJudgement = vi.fn();
const cancelJudgement = vi.fn();
const archiveSkill = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getOverlaps: () => getOverlaps(),
      getReport: (s: string | null) => getReport(s),
      pollJudgements: () => pollJudgements(),
      installJudge: () => installJudge(),
      requestJudgement: (n: string[]) => requestJudgement(n),
      cancelJudgement: (id: string) => cancelJudgement(id),
      archiveSkill: (p: string) => archiveSkill(p),
    },
  };
});

import Overlaps from "./Overlaps";

const base: Status = {
  claudeDirFound: true, claudeDir: "C:\c", lastIngest: null, firstRecord: null,
  parseErrors: 0, ingestFailedFiles: 0, pluginsWarning: false, extraDirs: [], judgeInstalled: false, intentInstalled: true, deepLinkRegistered: true,
};

const members = ["alpha", "beta"];

function judgement(over: Partial<Judgement>): Judgement {
  return { requestId: "r1", skills: members, status: "pending", result: null, requestedAt: "2026-12-11T00:00:00Z", completedAt: null, ...over };
}

beforeEach(() => {
  getOverlaps.mockReset().mockResolvedValue([{ members, maxSimilarity: 0.9 }]);
  getReport.mockReset().mockResolvedValue({ rows: [], unknown: [] });
  pollJudgements.mockReset().mockResolvedValue([]);
  installJudge.mockReset().mockResolvedValue(undefined);
  requestJudgement.mockReset().mockResolvedValue({ requestId: "r1", command: "/judge r1", opened: true });
  cancelJudgement.mockReset().mockResolvedValue(undefined);
  archiveSkill.mockReset().mockResolvedValue("id");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ASK = "Claude Code로 판단 요청";
const openGroup = async () => fireEvent.click(await screen.findByRole("button", { name: /유사도 90%/ }));

test("consent is required before installing the judge skill and requesting", async () => {
  render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  await openGroup();
  fireEvent.click(await screen.findByRole("button", { name: ASK }));
  expect(screen.getByText(/분석용 스킬 하나를/)).toBeTruthy();
  expect(installJudge).not.toHaveBeenCalled();
  expect(requestJudgement).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "설치하고 계속" }));
  await vi.waitFor(() => expect(requestJudgement).toHaveBeenCalledWith(members));
  expect(installJudge).toHaveBeenCalledTimes(1);
  expect(installJudge.mock.invocationCallOrder[0]).toBeLessThan(requestJudgement.mock.invocationCallOrder[0]);
});

test("declining the consent calls neither install nor request", async () => {
  render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  await openGroup();
  fireEvent.click(await screen.findByRole("button", { name: ASK }));
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(screen.queryByText(/분석용 스킬 하나를/)).toBeNull();
  expect(installJudge).not.toHaveBeenCalled();
  expect(requestJudgement).not.toHaveBeenCalled();
});

test("manual command panel shows the command and reports a copy failure", async () => {
  requestJudgement.mockResolvedValue({ requestId: "r1", command: "/judge r1", opened: false });
  const writeText = vi.fn().mockRejectedValue(new Error("denied"));
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(<Overlaps status={{ ...base, judgeInstalled: true }} version={0} onChanged={() => {}} />);
  await openGroup();
  fireEvent.click(await screen.findByRole("button", { name: ASK }));
  const input = (await screen.findByDisplayValue("/judge r1")) as HTMLInputElement;
  expect(input.readOnly).toBe(true);
  expect(installJudge).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "명령 복사" }));
  expect(await screen.findByText(/복사하지 못했습니다/)).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith("/judge r1");
});

test("done, pending and invalid judgements render as plain text", async () => {
  pollJudgements.mockResolvedValue([
    judgement({
      status: "done",
      result: {
        requestId: "r1",
        summary: "<b>요약문</b>",
        skills: [
          { name: "alpha", verdict: "keep", reason: "<i>유지 이유</i>" },
          { name: "beta", verdict: "archive", reason: "보관 이유" },
        ],
      },
    }),
  ]);
  const { container, unmount } = render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  await openGroup();
  expect(await screen.findByText("<b>요약문</b>")).toBeTruthy();
  expect(screen.getByText("유지")).toBeTruthy();
  expect(screen.getByText("보관 권고")).toBeTruthy();
  expect(screen.getByText(/<i>유지 이유<\/i>/)).toBeTruthy();
  expect(container.querySelector("b, i")).toBeNull();
  unmount();

  pollJudgements.mockResolvedValue([judgement({ status: "pending" })]);
  const second = render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  await openGroup();
  expect(await screen.findByText("대기 중")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "요청 취소" }));
  await vi.waitFor(() => expect(cancelJudgement).toHaveBeenCalledWith("r1"));
  second.unmount();

  pollJudgements.mockResolvedValue([judgement({ status: "invalid" })]);
  render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  await openGroup();
  expect(await screen.findByText("형식 오류")).toBeTruthy();
  expect(screen.getByText(/r1\.json/)).toBeTruthy();
});

test("polls every 2 s only while pending, and stops after done or unmount", async () => {
  vi.useFakeTimers();
  pollJudgements.mockResolvedValue([judgement({ status: "pending" })]);
  const { unmount } = render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(pollJudgements).toHaveBeenCalledTimes(1);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(pollJudgements).toHaveBeenCalledTimes(2);

  pollJudgements.mockResolvedValue([
    judgement({ status: "done", result: { requestId: "r1", summary: "끝", skills: [{ name: "alpha", verdict: "keep", reason: "x" }] } }),
  ]);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(pollJudgements).toHaveBeenCalledTimes(3);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4000);
  });
  expect(pollJudgements).toHaveBeenCalledTimes(3);

  pollJudgements.mockResolvedValue([judgement({ status: "pending" })]);
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000);
  });
  expect(pollJudgements).toHaveBeenCalledTimes(3);
});

test("groups show as cards with member tags and open into a detail view with a way back", async () => {
  getOverlaps.mockResolvedValue([
    { members, maxSimilarity: 0.9 },
    { members: ["g1", "g2", "g3", "g4", "g5", "g6"], maxSimilarity: 0.6 },
  ]);
  render(<Overlaps status={base} version={0} onChanged={() => {}} />);
  const big = await screen.findByRole("button", { name: /유사도 60%/ });
  expect(big.textContent).toContain("g4");
  expect(big.textContent).toContain("+2");
  expect(screen.queryByRole("button", { name: ASK })).toBeNull();

  fireEvent.click(big);
  expect(screen.getByRole("button", { name: ASK })).toBeTruthy();
  expect(screen.getByText("g1 외 5개")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "목록으로 돌아가기" }));
  expect(screen.queryByRole("button", { name: ASK })).toBeNull();
  expect(screen.getByRole("button", { name: /유사도 90%/ })).toBeTruthy();
});
