import { normalizeBarcode } from "@/shared/domain/barcode";

/**
 * Tells a USB keyboard-wedge barcode scanner (e.g. Honeywell Voyager 1250g in its default
 * "USB keyboard" mode) apart from a person typing. A scanner types the whole code as one burst of
 * keystrokes a few milliseconds apart, usually followed by Enter (CR suffix) or Tab, sometimes
 * with no terminator at all. People type keys 100ms+ apart.
 */
export interface WedgeOptions {
  /** A gap longer than this between two keys starts a new burst. */
  maxKeyGapMs: number;
  /** Average gap across the burst must stay under this. */
  maxAvgGapMs: number;
  /** Shortest code accepted when the burst ends with Enter/Tab. */
  minLength: number;
  /** Shortest code accepted when the burst just stops (scanner without a suffix). */
  minLengthNoSuffix: number;
}

export const DEFAULT_WEDGE_OPTIONS: WedgeOptions = {
  maxKeyGapMs: 80,
  maxAvgGapMs: 35,
  minLength: 6,
  minLengthNoSuffix: 8,
};

export type WedgeFeedResult = { kind: "code"; code: string; typed: string } | { kind: "none" };

export class WedgeDetector {
  private text = "";
  private first = 0;
  private last = 0;
  private readonly options: WedgeOptions;

  constructor(options: Partial<WedgeOptions> = {}) {
    this.options = { ...DEFAULT_WEDGE_OPTIONS, ...options };
  }

  /** Feeds one keydown (`KeyboardEvent.key`) at time `now` (ms). */
  feed(key: string, now: number): WedgeFeedResult {
    if (this.text && now - this.last > this.options.maxKeyGapMs) this.reset();

    if (key === "Enter" || key === "Tab") {
      const result = this.evaluate(this.options.minLength, now);
      this.reset();
      return result;
    }
    if (key.length !== 1) return { kind: "none" };

    if (!this.text) this.first = now;
    this.text += key;
    this.last = now;
    return { kind: "none" };
  }

  /** Called when no key arrived for a while: accepts a suffix-less burst. */
  flush(now: number): WedgeFeedResult {
    if (!this.text || now - this.last < this.options.maxKeyGapMs) return { kind: "none" };
    const result = this.evaluate(this.options.minLengthNoSuffix, this.last);
    this.reset();
    return result;
  }

  get pending(): boolean {
    return this.text.length > 0;
  }

  private evaluate(minLength: number, end: number): WedgeFeedResult {
    const typed = this.text;
    const code = normalizeBarcode(typed);
    if (code.length < minLength || typed.length < 2) return { kind: "none" };
    const avgGap = (Math.min(end, this.last) - this.first) / (typed.length - 1);
    if (avgGap > this.options.maxAvgGapMs) return { kind: "none" };
    return { kind: "code", code, typed };
  }

  private reset() {
    this.text = "";
    this.first = 0;
    this.last = 0;
  }
}
