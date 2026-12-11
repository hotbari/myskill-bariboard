import { expect, test } from "vitest";
import { pageWindow } from "./Pager";

test("shows every page when there are seven or fewer", () => {
  expect(pageWindow(1, 1)).toEqual([1]);
  expect(pageWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

test("keeps the first, last and neighbours with gaps for the rest", () => {
  expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, null, 20]);
  expect(pageWindow(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
  expect(pageWindow(20, 20)).toEqual([1, null, 17, 18, 19, 20]);
});
