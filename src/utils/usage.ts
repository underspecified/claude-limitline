import type { RateLimits, RateLimitWindow } from "./claude-hook.js";

export interface UsageData {
  resetAt: Date;
  percentUsed: number;
  isOverLimit: boolean;
}

// The budget windows of one render, from the statusline stdin `rate_limits`.
// A null window renders `--`.
export interface Usage {
  fiveHour: UsageData | null;
  sevenDay: UsageData | null;
}

// No real window resets further out than a week; this also rejects a
// resets_at given in milliseconds.
const MAX_RESET_AHEAD_MS = 8 * 24 * 60 * 60 * 1000;

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

function windowUsage(w: RateLimitWindow | null | undefined, now: number): UsageData | null {
  if (!isFiniteNumber(w?.used_percentage) || !isFiniteNumber(w.resets_at)) return null;
  const resetMs = w.resets_at * 1000;
  // Stdin updates only on an API response, so past its reset a window's
  // usage is unknown until the session's next reply.
  if (resetMs <= now || resetMs > now + MAX_RESET_AHEAD_MS) return null;
  const percentUsed = Math.min(100, Math.max(0, w.used_percentage));
  return { resetAt: new Date(resetMs), percentUsed, isOverLimit: percentUsed >= 100 };
}

/**
 * Each usable window of the stdin `rate_limits`. A window that is missing,
 * malformed or past its reset is null. Claude Code sends `rate_limits` only in
 * Claude.ai subscription sessions, from the session's first API response on.
 */
export function usageFromRateLimits(
  rateLimits: RateLimits | null | undefined,
  now: number = Date.now()
): Usage {
  return {
    fiveHour: windowUsage(rateLimits?.five_hour, now),
    sevenDay: windowUsage(rateLimits?.seven_day, now),
  };
}
