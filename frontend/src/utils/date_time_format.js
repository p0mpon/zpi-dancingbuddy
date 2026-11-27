export const formatDate = (dateString) => {
    if (!dateString) return "Unknown Date";

    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return "Unknown Date";

    return date.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
};

export function formatDuration(seconds) {
    if (seconds == null || Number.isNaN(Number(seconds))) return null;

    const totalSeconds = Math.max(0, Math.floor(Number(seconds)));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    const pad = (n) => String(n).padStart(2, "0");

    if (hours > 0) {
        return `${hours}:${pad(minutes)}:${pad(secs)}`;
    }

    return `${minutes}:${pad(secs)}`;
}