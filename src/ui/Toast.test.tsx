import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { splitSentences, ToastProvider, useToast } from "./Toast";

afterEach(cleanup);

test("splits after a period followed by a space, and keeps periods inside names", () => {
  expect(splitSentences("exec-report 보관 완료. 보관함에서 복원할 수 있습니다.")).toEqual(["exec-report 보관 완료.", "보관함에서 복원할 수 있습니다."]);
  expect(splitSentences("한 문장입니다.")).toEqual(["한 문장입니다."]);
  expect(splitSentences("복원하지 못했습니다: C:/Users/me/.claude/skills/a.b 를 찾지 못했습니다")).toHaveLength(1);
});

function Probe() {
  const toast = useToast();
  return <button onClick={() => toast.show("첫째 문장입니다. 둘째 문장입니다. 셋째 문장입니다.")}>show</button>;
}

test("each sentence of a toast is rendered on its own line", () => {
  const { container } = render(
    <ToastProvider>
      <Probe />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "show" }));
  const lines = Array.from(container.querySelectorAll(".toast-line")).map((n) => n.textContent);
  expect(lines).toEqual(["첫째 문장입니다.", "둘째 문장입니다.", "셋째 문장입니다."]);
});
