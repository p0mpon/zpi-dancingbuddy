import {formatDate, formatDuration} from "../date_time_format";

describe("date_time_format", () => {
    describe("formatDate", () => {
        test("returns 'Unknown Date' for empty or invalid input", () => {
            expect(formatDate(null)).toBe("Unknown Date");
            expect(formatDate(undefined)).toBe("Unknown Date");
            expect(formatDate("")).toBe("Unknown Date");
            expect(formatDate("not-a-date")).toBe("Unknown Date");
        });

        test("formats a valid ISO date string", () => {
            const formatted = formatDate("2026-05-15T14:30:00Z");
            expect(formatted).toContain("2026");
            expect(formatted).toContain("May");
        });
    });

    describe("formatDuration", () => {
        test("returns null for null, undefined, or NaN", () => {
            expect(formatDuration(null)).toBeNull();
            expect(formatDuration(undefined)).toBeNull();
            expect(formatDuration("abc")).toBeNull();
        });

        test("clamps negative values to 0:00", () => {
            expect(formatDuration(-10)).toBe("0:00");
        });

        test("formats seconds under an hour as m:ss", () => {
            expect(formatDuration(0)).toBe("0:00");
            expect(formatDuration(5)).toBe("0:05");
            expect(formatDuration(65)).toBe("1:05");
            expect(formatDuration(599)).toBe("9:59");
        });

        test("formats durations of an hour or more as h:mm:ss", () => {
            expect(formatDuration(3600)).toBe("1:00:00");
            expect(formatDuration(3661)).toBe("1:01:01");
        });
    });
});
