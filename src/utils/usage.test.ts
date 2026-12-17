import { describe, it, expect, vi } from "vitest";
import { usageFromRateLimits } from "./usage.js";
import type { RateLimits } from "./claude-hook.js";
import { Renderer } from "../renderer.js";
import { DEFAULT_CONFIG } from "../config/index.js";
import { BlockProvider } from "../segments/block.js";
import { WeeklyProvider } from "../segments/weekly.js";
import type { EnvironmentInfo } from "./environment.js";

vi.mock("./terminal.js", () => ({
  getTerminalWidth: vi.fn(() => 120),
}));

describe("a render from stdin rate_limits", () => {
  const NOW = Date.now();
  const inHours = (h: number) => Math.round(NOW / 1000) + h * 3600;

  const ENV: EnvironmentInfo = {
    directory: "proj",
    hostname: null,
    gitBranch: null,
    gitDirty: false,
    model: "Opus",
    contextPercent: 0,
  };

  const BOTH: RateLimits = {
    five_hour: { used_percentage: 37, resets_at: inHours(2) },
    seven_day: { used_percentage: 64, resets_at: inHours(72) },
  };

  function render(rateLimits: RateLimits | null | undefined): string {
    const usage = usageFromRateLimits(rateLimits, NOW);
    return new Renderer(DEFAULT_CONFIG).render(
      new BlockProvider().getBlockInfo(usage),
      new WeeklyProvider().getWeeklyInfo(usage),
      ENV
    );
  }

  const placeholders = (output: string) => output.match(/--/g)?.length ?? 0;

  it("shows both windows' percentages", () => {
    const output = render(BOTH);

    expect(output).toContain("37%");
    expect(output).toContain("64%");
    expect(placeholders(output)).toBe(0);
  });

  it("shows -- for a window stdin doesn't carry", () => {
    const output = render({ five_hour: BOTH.five_hour });

    expect(output).toContain("37%");
    expect(placeholders(output)).toBe(1);
  });

  it("shows -- on both windows before the session's first reply", () => {
    expect(placeholders(render(undefined))).toBe(2);
  });

  it("shows -- on both windows in an API-key session (rate_limits: null)", () => {
    expect(placeholders(render(null))).toBe(2);
  });

  it("shows -- for a window past its reset", () => {
    const output = render({
      five_hour: { used_percentage: 95, resets_at: inHours(-1) },
      seven_day: BOTH.seven_day,
    });

    expect(output).not.toContain("95%");
    expect(output).toContain("64%");
    expect(placeholders(output)).toBe(1);
  });
});

describe("usageFromRateLimits", () => {
  const NOW = 1_800_000_000_000; // epoch ms
  const inHours = (h: number) => NOW / 1000 + h * 3600; // epoch seconds

  it("converts both windows, reading resets_at as epoch seconds", () => {
    const usage = usageFromRateLimits(
      {
        five_hour: { used_percentage: 42, resets_at: inHours(2) },
        seven_day: { used_percentage: 100, resets_at: inHours(72) },
      },
      NOW
    );

    expect(usage.fiveHour).toEqual({
      percentUsed: 42,
      resetAt: new Date(NOW + 2 * 3600_000),
      isOverLimit: false,
    });
    expect(usage.sevenDay).toEqual({
      percentUsed: 100,
      resetAt: new Date(NOW + 72 * 3600_000),
      isOverLimit: true,
    });
  });

  it("keeps a window null when stdin omits it", () => {
    const usage = usageFromRateLimits(
      { five_hour: { used_percentage: 5, resets_at: inHours(1) } },
      NOW
    );

    expect(usage.fiveHour?.percentUsed).toBe(5);
    expect(usage.sevenDay).toBeNull();
  });

  it("has no windows without rate_limits, or with rate_limits: null (an API-key session)", () => {
    expect(usageFromRateLimits(undefined, NOW)).toEqual({ fiveHour: null, sevenDay: null });
    expect(usageFromRateLimits(null, NOW)).toEqual({ fiveHour: null, sevenDay: null });
  });

  it.each([
    ["a string percentage", { used_percentage: "42", resets_at: inHours(1) }],
    ["a string resets_at", { used_percentage: 42, resets_at: String(inHours(1)) }],
    ["a missing resets_at", { used_percentage: 42 }],
    ["a missing used_percentage", { resets_at: inHours(1) }],
    ["an infinite percentage (1e999)", { used_percentage: Infinity, resets_at: inHours(1) }],
    ["a NaN percentage", { used_percentage: NaN, resets_at: inHours(1) }],
    ["an infinite resets_at", { used_percentage: 42, resets_at: Infinity }],
    ["a -Infinity resets_at", { used_percentage: 42, resets_at: -Infinity }],
    ["resets_at in milliseconds", { used_percentage: 42, resets_at: inHours(1) * 1000 }],
    ["resets_at more than 8 days out", { used_percentage: 42, resets_at: inHours(8 * 24 + 1) }],
  ])("has no window for one with %s", (_label, window) => {
    const usage = usageFromRateLimits(
      { five_hour: window as never, seven_day: window as never },
      NOW
    );

    expect(usage).toEqual({ fiveHour: null, sevenDay: null });
  });

  it("clamps the percentage to 0-100", () => {
    const usage = usageFromRateLimits(
      {
        five_hour: { used_percentage: -5, resets_at: inHours(1) },
        seven_day: { used_percentage: 105, resets_at: inHours(24) },
      },
      NOW
    );

    expect(usage.fiveHour?.percentUsed).toBe(0);
    expect(usage.sevenDay?.percentUsed).toBe(100);
    expect(usage.sevenDay?.isOverLimit).toBe(true);
  });

  it("has no window once its resets_at has passed, since its usage is unknown until the next reply", () => {
    const usage = usageFromRateLimits(
      { five_hour: { used_percentage: 95, resets_at: inHours(-1) } },
      NOW
    );

    expect(usage.fiveHour).toBeNull();
  });

  it("keeps a valid window when the other is malformed", () => {
    const usage = usageFromRateLimits(
      {
        five_hour: { used_percentage: 37, resets_at: inHours(2) },
        seven_day: { used_percentage: 64 },
      },
      NOW
    );

    expect(usage.fiveHour?.percentUsed).toBe(37);
    expect(usage.sevenDay).toBeNull();
  });
});
