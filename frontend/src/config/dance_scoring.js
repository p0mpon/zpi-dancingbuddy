export const SCORES_TABLE = {
    bad: 0.0,
    good: 0.4,
    great: 0.65,
    perfect: 0.85
}

export function getEndScore(option) {
    if (!Object.prototype.hasOwnProperty.call(SCORES_TABLE, option) || SCORES_TABLE[option] == null) {
        return 0;
    }
    return Math.round(SCORES_TABLE[option] * 100);
}