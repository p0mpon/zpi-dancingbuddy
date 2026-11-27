import {getEndScore, SCORES_TABLE} from "../dance_scoring";

describe("dance_scoring", () => {
    test("getEndScore returns percentage for known options", () => {
        expect(getEndScore("bad")).toBe(0);
        expect(getEndScore("good")).toBe(50);
        expect(getEndScore("great")).toBe(70);
        expect(getEndScore("perfect")).toBe(85);
    });

    test("getEndScore returns 0 for unknown or prototype keys", () => {
        expect(getEndScore("unknown")).toBe(0);
        expect(getEndScore(null)).toBe(0);
        expect(getEndScore("toString")).toBe(0);
        expect(SCORES_TABLE).toHaveProperty("perfect");
    });
});
