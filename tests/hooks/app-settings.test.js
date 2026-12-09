import { describe, expect, it } from "vitest";

import { loadHook } from "./load-hook.js";

const { hospitalDateOf } = loadHook("app-settings.js");

describe("hospitalDateOf", () => {
    it("is the date at the hospital, not in UTC", () => {
        // 20:30 UTC is already the next day at UTC+05:00.
        expect(hospitalDateOf(null, "2026-03-01 20:30:00.000Z", 300)).toBe(
            "2026-03-02",
        );
        expect(hospitalDateOf(null, "2026-03-01T18:00:00Z", 300)).toBe(
            "2026-03-01",
        );
    });

    it("is behind UTC for a hospital west of it", () => {
        expect(hospitalDateOf(null, "2026-03-02 03:00:00.000Z", -480)).toBe(
            "2026-03-01",
        );
    });

    it("is empty for an empty or unreadable value", () => {
        expect(hospitalDateOf(null, "", 300)).toBe("");
        expect(hospitalDateOf(null, "soon", 300)).toBe("");
    });
});
