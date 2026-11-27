import {DIFFICULTY_OPTIONS, getFilterGroupsForMode, getOptionLabel,} from "../filters";

describe("filters config", () => {
    describe("getFilterGroupsForMode", () => {
        test("returns only filter groups matching modeConfig.filters", () => {
            const groups = getFilterGroupsForMode({filters: ["difficulty", "visibility"]});
            expect(groups.map((g) => g.id)).toEqual(["difficulty", "visibility"]);
        });

        test("returns empty array when modeConfig is missing or has no filters", () => {
            expect(getFilterGroupsForMode(null)).toEqual([]);
            expect(getFilterGroupsForMode({})).toEqual([]);
        });
    });

    describe("getOptionLabel", () => {
        test("returns matching option label", () => {
            expect(getOptionLabel(DIFFICULTY_OPTIONS, "beginner")).toBe("Beginner");
            expect(getOptionLabel(DIFFICULTY_OPTIONS, "advanced")).toBe("Advanced");
        });

        test("returns empty string for falsy key and fallback for unknown key", () => {
            expect(getOptionLabel(DIFFICULTY_OPTIONS, "")).toBe("");
            expect(getOptionLabel(DIFFICULTY_OPTIONS, null)).toBe("");
            expect(getOptionLabel(DIFFICULTY_OPTIONS, "expert")).toBe("expert");
            expect(getOptionLabel(DIFFICULTY_OPTIONS, "expert", "N/A")).toBe("N/A");
        });
    });
});
