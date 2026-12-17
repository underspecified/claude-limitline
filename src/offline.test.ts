import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The budget comes only from the statusline's stdin (#9): no source file may
// call the network or read a token from a credential store.
const SRC = path.dirname(fileURLToPath(import.meta.url));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [full] : [];
  });
}

describe("offline", () => {
  it.each(sourceFiles(SRC).map((f) => path.relative(SRC, f)))(
    "%s calls no network and reads no credential",
    (file) => {
      const text = fs.readFileSync(path.join(SRC, file), "utf-8");

      const hit = text.match(/\bfetch\(|https?:\/\/|credential|keychain|oauth/i);

      expect(hit?.[0]).toBeUndefined();
    }
  );
});
