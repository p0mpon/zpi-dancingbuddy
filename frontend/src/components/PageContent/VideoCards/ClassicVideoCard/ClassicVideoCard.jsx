import {Button, Card} from "react-bootstrap";
import React from "react";
import {Clock, Film, Heart, HeartFill, MusicNoteBeamed, Play, PlayFill} from "react-bootstrap-icons";
import UserAvatar from "../../UserAvatar";
import {formatDuration} from "../../../../utils/date_time_format";
import {useNavigate} from "react-router-dom";
import './ClassicVideoCard.css';
import {DIFFICULTY_OPTIONS, getOptionLabel} from "../../../../config/filters";
import {useVideoLikes} from "../../../../hooks/useVideoLikes";

export default function ClassicVideoCard({mode, video, showPreview, onVideoUpdated}) {
    const navigate = useNavigate();
    const {isLiking, isLiked, handleLikeClick} = useVideoLikes(video, onVideoUpdated);
    if (!video) return null;

    const handlePlayClick = (e) => {
        e.stopPropagation();
        if (
            mode === "user_specific"
            && ["failed", "invalid"].includes(video.analysis_status)
        ) {
            showPreview?.(video);
            return;
        }

        navigate(`/video/${video.id}`, {
            state: {
                currentVideo: video,
                mode,
            },
        });
    };

    const likeContent = (
        <span className="d-inline-flex flex-row align-items-center gap-2">
            {typeof video.likes_count === "number" && (
                <span className="classic-video-card__likes-count">
                    {video.likes_count.toLocaleString()}
                </span>
            )}
            {isLiked ? (
                <HeartFill size={22} className="classic-video-card__heart-icon"/>
            ) : (
                <Heart size={22} className="classic-video-card__heart-icon"/>
            )}
        </span>
    );

    return (
        <Card
            className="classic-video-card w-100 border-0 overflow-hidden"
            onClick={() => showPreview?.(video)}
        >
            <div className="classic-video-card__inner d-flex">
                <div className="classic-video-card__thumb flex-shrink-0 bg-dark">
                    {video.thumbnail_url ? (
                        <img
                            src={video.thumbnail_url}
                            alt={`${video.title} thumbnail`}
                            className="w-100 h-100 object-fit-cover"
                        />
                    ) : (
                        <div className="w-100 h-100 d-flex align-items-center justify-content-center">
                            <Film size={72} className="text-secondary"/>
                        </div>
                    )}
                </div>

                <div className="classic-video-card__body flex-grow-1 min-w-0 d-flex justify-content-between gap-3">
                    <div className="d-flex flex-column justify-content-between min-w-0 flex-grow-1">
                        <div>
                            <div className="d-flex align-items-center flex-wrap gap-2 mb-1">
                                <h2 className="classic-video-card__title mb-0 text-truncate">
                                    {video.title}
                                </h2>

                                {video.difficulty && (
                                    <span className="classic-video-card__difficulty-badge">
                                        {getOptionLabel(DIFFICULTY_OPTIONS, video.difficulty)}
                                    </span>
                                )}

                            </div>

                            {mode === "user_specific" && (
                                <div className={"text-start"}>
                                    <span className="text-light">Analysis status:{" "}
                                        <strong className="text-white">
                                            {video.analysis_status}
                                        </strong>
                                    </span>
                                </div>
                            )}

                            <div className="classic-video-card__author-row d-flex align-items-center gap-2 mb-2">
                                {mode !== "user_specific" ? (
                                    <>
                                        <span>
                                            video by{" "}
                                        </span>
                                        <span className="d-inline-flex align-items-center flex-nowrap gap-2">
                                            <span className="classic-video-card__author-name">
                                                {video.author_nickname}
                                            </span>
                                            <UserAvatar
                                                avatarUrl={video.author_avatar_url}
                                                size="22px"
                                            />
                                        </span>
                                        {video.is_mine && (
                                            <span className="classic-video-card__by-you-chip">
                                                by You
                                            </span>
                                        )}

                                        {video.visibility === "private" && (
                                            <span className="classic-video-card__private-badge">
                                                Private
                                            </span>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        {video.visibility === "private" && (
                                            <span className="classic-video-card__private-badge">
                                                Private
                                            </span>
                                        )}
                                    </>
                                )}
                            </div>

                            {video.times_played != null && (
                                <div className="classic-video-card__meta-line d-flex align-items-center gap-2 mb-2">
                                    <Play size={16} className="flex-shrink-0"/>
                                    <strong className="text-white fw-semibold">
                                        {typeof video.times_played === "number"
                                            ? video.times_played.toLocaleString()
                                            : video.times_played}
                                    </strong>
                                </div>
                            )}
                        </div>

                        <div className="d-flex flex-column gap-1 mt-1 min-w-0">
                            {(video.song_title || video.song_author) && (
                                <div className="classic-video-card__meta-line d-flex align-items-center gap-2">
                                    <MusicNoteBeamed size={15} className="flex-shrink-0"/>
                                    <span
                                        className="classic-video-card__meta-text"
                                    >
                                        {video.song_title || "Unknown Song"}
                                        {video.song_author ? (
                                            <>
                                                {" "}
                                                <span>by</span>{" "}
                                                {video.song_author}
                                            </>
                                        ) : null}
                                    </span>
                                </div>
                            )}

                            {video.duration_seconds && (
                                <div className="classic-video-card__meta-line d-flex align-items-center gap-2">
                                    <Clock size={15} className="flex-shrink-0"/>
                                    <span>{formatDuration(video.duration_seconds)}</span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="d-flex flex-column align-items-end justify-content-between flex-shrink-0">
                        {video.visibility !== "private" ? (
                            <Button
                                type="button"
                                variant="link"
                                onClick={handleLikeClick}
                                disabled={isLiking}
                                aria-label={isLiked ? "Unlike video" : "Like video"}
                                className="classic-video-card__like-btn p-0 text-decoration-none d-flex flex-column align-items-center gap-1"
                            >
                                {likeContent}
                            </Button>
                        ) : (
                            <div
                                aria-label="Likes count"
                                className="classic-video-card__like-btn d-flex flex-column align-items-center gap-1"
                            >
                                {likeContent}
                            </div>
                        )}

                        <Button
                            type="button"
                            variant="link"
                            onClick={handlePlayClick}
                            className="classic-video-card__play-cta p-0 border-0 text-decoration-none d-inline-flex align-items-center gap-2"
                            aria-label={`Play ${video.title}`}
                        >
                            <span>PLAY</span>
                            <PlayFill size={16}/>
                        </Button>
                    </div>
                </div>
            </div>
        </Card>
    )
}