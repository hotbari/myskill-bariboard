import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import tauriConfRaw from "../../src-tauri/tauri.conf.json?raw";

const appVersion = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, appVersion: () => appVersion() } };
});

import AboutCard from "./AboutCard";

const conf = JSON.parse(tauriConfRaw);

beforeEach(() => {
  appVersion.mockReset().mockResolvedValue("0.1.0");
});
afterEach(cleanup);

const loaders = (eula: () => Promise<string>, notices: () => Promise<string>) => ({ eula, notices });

test("shows the version and the same publisher as the bundle config", async () => {
  render(<AboutCard loaders={loaders(async () => "E", async () => "N")} />);
  expect(await screen.findByText("0.1.0")).toBeTruthy();
  expect(screen.getByText(conf.bundle.publisher)).toBeTruthy();
});

test("a failed version lookup shows a dash instead of breaking the card", async () => {
  appVersion.mockRejectedValue(new Error("no tauri"));
  render(<AboutCard loaders={loaders(async () => "E", async () => "N")} />);
  expect(await screen.findByText("앱 정보")).toBeTruthy();
  await waitFor(() => expect(screen.getByText("-")).toBeTruthy());
});

test("opens the EULA text and closes it again", async () => {
  render(<AboutCard loaders={loaders(async () => "사용권 본문입니다", async () => "N")} />);
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  expect(await screen.findByText("사용권 본문입니다")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.queryByText("사용권 본문입니다")).toBeNull();
});

test("a loading failure shows an error and can be retried", async () => {
  const eula = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce("두 번째는 성공");
  render(<AboutCard loaders={loaders(eula, async () => "N")} />);
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  expect(await screen.findByText("두 번째는 성공")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a late answer for a document that is no longer open does not overwrite the current one", async () => {
  let resolveEula: (t: string) => void = () => {};
  const eula = () => new Promise<string>((r) => (resolveEula = r));
  render(<AboutCard loaders={loaders(eula, async () => "고지 본문")} />);
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  fireEvent.click(screen.getByRole("button", { name: "오픈소스 고지 보기" }));
  expect(await screen.findByText("고지 본문")).toBeTruthy();
  resolveEula("늦게 온 사용권");
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText("늦게 온 사용권")).toBeNull();
  expect(screen.getByText("고지 본문")).toBeTruthy();
});
