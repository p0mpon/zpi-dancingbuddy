import {useState} from "react";
import {LikeVideo, UnlikeVideo} from "../api/calls";

export function useVideoLikes(video, onVideoUpdate) {
    const [isLiking, setIsLiking] = useState(false);
    const isLiked = Boolean(video?.liked_by_me);
    const handleLikeClick = async (e) => {
        e.stopPropagation();
        if (isLiking || !video) return;

        setIsLiking(true);
        try {
            const nextLiked = !isLiked;
            const response = nextLiked
                ? await LikeVideo(video.id)
                : await UnlikeVideo(video.id);

            const currentCount = typeof video.likes_count === "number" ? video.likes_count : 0;
            const nextCount =
                typeof response?.likes_count === "number"
                    ? response.likes_count
                    : Math.max(0, currentCount + (nextLiked ? 1 : -1));

            const updatedVideo = {
                ...video,
                ...(typeof response === "object" && response !== null ? response : {}),
                liked_by_me:
                    typeof response?.liked_by_me === "boolean"
                        ? response.liked_by_me
                        : nextLiked,
                likes_count: nextCount,
            };

            onVideoUpdate?.(updatedVideo);
        } catch (err) {
            if (err.response?.status !== 401) {
                console.error("Failed to toggle like.");
            }
        } finally {
            setIsLiking(false);
        }
    };

    return {isLiking, isLiked, handleLikeClick};
}