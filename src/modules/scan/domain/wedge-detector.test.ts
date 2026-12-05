import { describe, expect, it } from "vitest";
import { WedgeDetector } from "./wedge-detector";

function type(detector: WedgeDetector, keys: string[], start: number, gap: number) {
  let t = start;
  let last = detector.feed(keys[0]!, t);
  for (const key of keys.slice(1)) {
    t += gap;
    last = detector.feed(key, t);
  }
  return { result: last, end: t };
}

const EAN = "7790001234567".split("");

describe("WedgeDetector", () => {
  it("detects a fast burst ending in Enter", () => {
    const { result } = type(new WedgeDetector(), [...EAN, "Enter"], 0, 8);
    expect(result).toEqual({ kind: "code", code: "7790001234567", typed: "7790001234567" });
  });

  it("accepts Tab as the terminator", () => {
    const { result } = type(new WedgeDetector(), [...EAN, "Tab"], 0, 5);
    expect(result.kind).toBe("code");
  });

  it("ignores human typing speed", () => {
    const { result } = type(new WedgeDetector(), [...EAN, "Enter"], 0, 120);
    expect(result.kind).toBe("none");
  });

  it("ignores short bursts", () => {
    const { result } = type(new WedgeDetector(), ["1", "2", "3", "Enter"], 0, 5);
    expect(result.kind).toBe("none");
  });

  it("detects a burst without suffix on flush", () => {
    const detector = new WedgeDetector();
    const { end } = type(detector, EAN, 0, 6);
    expect(detector.flush(end + 20).kind).toBe("none");
    expect(detector.flush(end + 100)).toEqual({ kind: "code", code: "7790001234567", typed: "7790001234567" });
    expect(detector.pending).toBe(false);
  });

  it("does not flush short suffix-less bursts", () => {
    const detector = new WedgeDetector();
    const { end } = type(detector, ["1", "2", "3", "4", "5", "6"], 0, 5);
    expect(detector.flush(end + 200).kind).toBe("none");
  });

  it("starts over after a pause, so a slow key before the scan does not break it", () => {
    const detector = new WedgeDetector();
    detector.feed("a", 0);
    const { result } = type(detector, [...EAN, "Enter"], 500, 8);
    expect(result).toMatchObject({ kind: "code", code: "7790001234567" });
  });

  it("ignores modifier keys inside the burst", () => {
    const { result } = type(new WedgeDetector(), ["Shift", ...EAN, "Enter"], 0, 7);
    expect(result).toMatchObject({ kind: "code", code: "7790001234567" });
  });
});
