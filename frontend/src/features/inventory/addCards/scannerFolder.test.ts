import { expect, it } from "vitest";
import { FolderWatch } from "./scannerFolder";

const scan = (name: string, contents: string, lastModified: number) => new File([contents], name, { lastModified });

it("takes in new pictures once each, when the scanner has finished writing them", () => {
  const old = scan("old.jpg", "old", 1);
  const watch = new FolderWatch([old]);
  const half = scan("2.jpg", "ha", 3);
  const whole = scan("2.jpg", "half", 4);
  const other = scan("10.jpg", "TEST", 4);

  expect(watch.newPictures([old, half])).toEqual([]);
  expect(watch.newPictures([old, whole, other])).toEqual([]);
  expect(watch.newPictures([old, other, whole])).toEqual([whole, other]);
  expect(watch.newPictures([old, whole, other])).toEqual([]);

  const sameName = scan("2.jpg", "next card", 9);
  watch.newPictures([sameName]);
  expect(watch.newPictures([sameName])).toEqual([sameName]);
});
