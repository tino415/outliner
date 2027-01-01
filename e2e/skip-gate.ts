import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

const notChromium = ["iphone", "firefox", "webkit"];

export const expectedSkips: { title: string; skippedIn: string[] }[] = [
  { title: "the item menu stays open after a real long press ends, and its actions leave the keyboard closed", skippedIn: notChromium },
  { title: "swipes on rows", skippedIn: notChromium },
  { title: "swipes on the bottom bar", skippedIn: notChromium },
  { title: "a card held with a finger and dragged moves to another column", skippedIn: ["desktop", ...notChromium] },
  { title: "touches on a board", skippedIn: ["iphone"] },
  { title: "pasting several lines creates several items", skippedIn: ["firefox"] },
  { title: "Shift-click selects a range and copy puts it on the clipboard", skippedIn: notChromium },
  { title: "pasting an image adds a child that shows it and leaves the note alone, without sync too", skippedIn: notChromium },
  { title: "pasting an image in a note adds the child and a reference to it at the caret", skippedIn: notChromium },
  { title: "Mod+ArrowUp folds it to its file name and a reload keeps it folded", skippedIn: notChromium },
  { title: "a finger dragged sideways over a board card scrolls the board", skippedIn: ["desktop"] },
  { title: "sideways drags on scrolling columns", skippedIn: ["iphone"] },
  { title: "a finger dragged sideways across a node scrolls the page and completes nothing", skippedIn: ["iphone"] },
  { title: "a finger dragged sideways across a map node scrolls the map and completes nothing", skippedIn: ["iphone"] },
  { title: "on a touch tablet the path card stays clear of the right safe area", skippedIn: ["iphone"] },
  { title: "real fingers on a drawing", skippedIn: ["iphone"] },
];

export default class SkipGate implements Reporter {
  private unexpected: string[] = [];

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status !== "skipped" || isExpectedSkip(test)) return;
    this.unexpected.push(`[${projectOf(test)}] ${test.titlePath().slice(2).join(" › ")}`);
  }

  onEnd(result: FullResult) {
    if (!this.unexpected.length) return;
    console.error(`\n${this.unexpected.length} skipped tests are not in expectedSkips (e2e/skip-gate.ts):`);
    for (const line of this.unexpected) console.error(`  ${line}`);
    return { status: result.status === "passed" ? ("failed" as const) : result.status };
  }
}

function isExpectedSkip(test: TestCase): boolean {
  const titles = test.titlePath();
  return expectedSkips.some((skip) => titles.includes(skip.title) && skip.skippedIn.includes(projectOf(test)));
}

function projectOf(test: TestCase): string {
  return test.parent.project()?.name ?? "";
}
