import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { IntentAnalysis, IntentResult, Status } from "../api";

const pollIntentAnalyses = vi.fn();
const requestIntentAnalysis = vi.fn();
const installIntent = vi.fn();
const cancelJudgement = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      pollIntentAnalyses: () => pollIntentAnalyses(),
      requestIntentAnalysis: (n: string) => requestIntentAnalysis(n),
      installIntent: () => installIntent(),
      cancelJudgement: (id: string) => cancelJudgement(id),
    },
  };
});

import IntentPanel from "./IntentPanel";

const status: Status = {
  claudeDirFound: true, claudeDir: "C:\\c", lastIngest: null, firstRecord: null,
  parseErrors: 0, ingestFailedFiles: 0, pluginsWarning: false, extraDirs: [], judgeInstalled: false, intentInstalled: true, deepLinkRegistered: true,
};

const result: IntentResult = {
  requestId: "r1", skill: "deep", summary: "<b>요약문</b>",
  intents: [{ name: "버그 분석", share: "high", description: "로그인 오류 원인을 찾는다" }],
  gaps: [{ kind: "out_of_scope", note: "문서 작성에도 쓰인다" }],
  suggestion: { description: "고친 설명문 초안", triggers: ["오류 원인 분석"] },
};

function analysis(over: Partial<IntentAnalysis>): IntentAnalysis {
  return { requestId: "r1", skill: "deep", status: "pending", result: null, readCalls: 0, totalCalls: 0, requestedAt: "2026-12-11T00:00:00Z", completedAt: null, ...over };
}

beforeEach(() => {
  pollIntentAnalyses.mockReset().mockResolvedValue([]);
  requestIntentAnalysis.mockReset().mockResolvedValue({ requestId: "r1", command: "/skill-dashboard-intent r1", opened: true });
  installIntent.mockReset().mockResolvedValue(undefined);
  cancelJudgement.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ASK = "Claude Code로 분석 요청";
const render_ = (s: Status = status, onChanged = () => {}) => render(<IntentPanel skill="deep" status={s} onChanged={onChanged} />);

describe("request flow", () => {
  test("installed: requests the chosen skill right away", async () => {
    render_();
    fireEvent.click(await screen.findByRole("button", { name: ASK }));
    await vi.waitFor(() => expect(requestIntentAnalysis).toHaveBeenCalledWith("deep"));
    expect(installIntent).not.toHaveBeenCalled();
  });

  test("not installed: asks for consent, installs first, then requests", async () => {
    render_({ ...status, intentInstalled: false });
    fireEvent.click(await screen.findByRole("button", { name: ASK }));
    expect(screen.getByText(/분석용 스킬 하나를/)).toBeTruthy();
    expect(installIntent).not.toHaveBeenCalled();
    expect(requestIntentAnalysis).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "설치하고 계속" }));
    await vi.waitFor(() => expect(requestIntentAnalysis).toHaveBeenCalledWith("deep"));
    expect(installIntent.mock.invocationCallOrder[0]).toBeLessThan(requestIntentAnalysis.mock.invocationCallOrder[0]);
  });

  test("declining the consent calls neither install nor request", async () => {
    render_({ ...status, intentInstalled: false });
    fireEvent.click(await screen.findByRole("button", { name: ASK }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText(/분석용 스킬 하나를/)).toBeNull();
    expect(installIntent).not.toHaveBeenCalled();
    expect(requestIntentAnalysis).not.toHaveBeenCalled();
  });

  test("when Claude Code could not be opened it shows the command and reports a copy failure", async () => {
    requestIntentAnalysis.mockResolvedValue({ requestId: "r1", command: "/skill-dashboard-intent r1", opened: false });
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render_();
    fireEvent.click(await screen.findByRole("button", { name: ASK }));
    const input = (await screen.findByDisplayValue("/skill-dashboard-intent r1")) as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "명령 복사" }));
    expect(await screen.findByText(/명령을 복사하지 못했습니다/)).toBeTruthy();
  });

  test("a request error is shown", async () => {
    requestIntentAnalysis.mockRejectedValue("목록에 없는 스킬입니다: deep");
    render_();
    fireEvent.click(await screen.findByRole("button", { name: ASK }));
    expect(await screen.findByText(/목록에 없는 스킬입니다/)).toBeTruthy();
  });
});

describe("states", () => {
  test("pending shows the steps, disables the request and can be cancelled", async () => {
    pollIntentAnalyses.mockResolvedValue([analysis({ status: "pending" })]);
    render_();
    expect(await screen.findByText("대기 중")).toBeTruthy();
    expect(screen.getByLabelText("판단 진행 단계")).toBeTruthy();
    expect((screen.getByRole("button", { name: ASK }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "요청 취소" }));
    await vi.waitFor(() => expect(cancelJudgement).toHaveBeenCalledWith("r1"));
  });

  test("done renders the result as plain text with coverage, and copies the suggested description", async () => {
    pollIntentAnalyses.mockResolvedValue([analysis({ status: "done", result, readCalls: 7, totalCalls: 12 })]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = render_();
    expect(await screen.findByText("<b>요약문</b>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText(/발화를 읽을 수 있었던 호출 7\/12/)).toBeTruthy();
    expect(screen.getByText("버그 분석")).toBeTruthy();
    expect(screen.getByText("많음")).toBeTruthy();
    expect(screen.getByText("문서 작성에도 쓰인다")).toBeTruthy();
    expect(screen.getByText("설명 밖에서 쓰임")).toBeTruthy();
    expect(screen.getByText("오류 원인 분석")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "설명문 복사" }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("고친 설명문 초안"));
    expect(await screen.findByText("복사했습니다.")).toBeTruthy();
  });

  test("a failed copy of the suggestion tells the user to copy by hand", async () => {
    pollIntentAnalyses.mockResolvedValue([analysis({ status: "done", result, readCalls: 1, totalCalls: 1 })]);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
    render_();
    fireEvent.click(await screen.findByRole("button", { name: "설명문 복사" }));
    expect(await screen.findByText(/초안을 복사하지 못했습니다/)).toBeTruthy();
  });

  test("zero readable calls says the analysis rests on the description only", async () => {
    pollIntentAnalyses.mockResolvedValue([analysis({ status: "done", result, readCalls: 0, totalCalls: 5 })]);
    render_();
    expect(await screen.findByText(/대화 기록이 남아 있지 않아 설명문 중심으로 분석했습니다/)).toBeTruthy();
    expect(screen.getByText(/발화를 읽을 수 있었던 호출 0\/5/)).toBeTruthy();
  });

  test("invalid shows the result path and expired says it timed out", async () => {
    pollIntentAnalyses.mockResolvedValue([analysis({ status: "invalid" })]);
    const first = render_();
    expect(await screen.findByText("형식 오류")).toBeTruthy();
    expect(screen.getByText(/r1\.json/)).toBeTruthy();
    first.unmount();

    pollIntentAnalyses.mockResolvedValue([analysis({ status: "expired" })]);
    render_();
    expect(await screen.findByText("시간이 지나 취소됨")).toBeTruthy();
  });

  test("another skill's analysis is not shown", async () => {
    pollIntentAnalyses.mockResolvedValue([
      analysis({ requestId: "r2", skill: "other", status: "done", result }),
      analysis({ requestId: "r1", skill: "deep", status: "expired" }),
    ]);
    render_();
    expect(await screen.findByText("시간이 지나 취소됨")).toBeTruthy();
    expect(screen.queryByText("<b>요약문</b>")).toBeNull();
    expect(screen.queryByText("완료")).toBeNull();
  });
});

test("two rapid clicks send exactly one request", async () => {
  let resolve!: (v: unknown) => void;
  requestIntentAnalysis.mockReturnValue(new Promise((res) => (resolve = res)));
  render_();
  const button = await screen.findByRole("button", { name: ASK });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(requestIntentAnalysis).toHaveBeenCalledTimes(1);
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await act(async () => {
    resolve({ requestId: "r1", command: "/skill-dashboard-intent r1", opened: true });
  });
  await vi.waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
});

test("duplicate intent names and trigger phrases all render without warnings", async () => {
  const dup: IntentResult = {
    ...result,
    intents: [result.intents[0], { ...result.intents[0] }],
    suggestion: { description: "초안", triggers: ["같은 문구", "같은 문구"] },
  };
  pollIntentAnalyses.mockResolvedValue([analysis({ status: "done", result: dup, readCalls: 1, totalCalls: 1 })]);
  const spy = vi.spyOn(console, "error");
  render_();
  expect((await screen.findAllByText("버그 분석")).length).toBe(2);
  expect(screen.getAllByText("같은 문구").length).toBe(2);
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});

test("polls every 2 s only while pending and stops after done or unmount", async () => {
  vi.useFakeTimers();
  pollIntentAnalyses.mockResolvedValue([analysis({ status: "pending" })]);
  const { unmount } = render_();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(pollIntentAnalyses).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(pollIntentAnalyses).toHaveBeenCalledTimes(2);
  pollIntentAnalyses.mockResolvedValue([analysis({ status: "done", result, readCalls: 1, totalCalls: 1 })]);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(pollIntentAnalyses).toHaveBeenCalledTimes(3);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000);
  });
  expect(pollIntentAnalyses).toHaveBeenCalledTimes(3);
  unmount();
});
