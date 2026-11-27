import React from "react";
import {useVideo} from "../../../../../context/VideoContext";
import {formatDuration} from "../../../../../utils/date_time_format";
import UserAvatar from "../../../../PageContent/UserAvatar";
import './DetailsTab.css'

export default function DetailsTab() {
    const { currentVideo } = useVideo();

    return (
        <div
            className="details-tab overflow-y-auto pe-2"
            style={{ maxHeight: "460px" }}
        >
            {(currentVideo.author_nickname || currentVideo.is_mine || currentVideo.visibility === "private") && (
                <div className="d-flex align-items-center gap-2 mb-3">
                    {currentVideo.author_nickname && (
                        <>
                            <span className="details-label">by</span>
                            <UserAvatar avatarUrl={currentVideo.author_avatar_url} size={40}/>
                            <span className="details-author fw-semibold">
                                {currentVideo.author_nickname}
                            </span>
                        </>
                    )}
                    {currentVideo.is_mine && (
                        <span className="details-by-you-badge">
                            by You
                        </span>
                    )}
                    {currentVideo.visibility === "private" && (
                        <span className="details-private-badge">
                            Private
                        </span>
                    )}
                </div>
            )}

            <div className="details-meta d-flex flex-column gap-2 mb-3">
                {currentVideo.song_title && (
                <div>
                    <span className="details-label">Song: </span>
                    <span className="details-value">{currentVideo.song_title}</span>
                </div>
                )}

                {currentVideo.song_author && (
                <div>
                    <span className="details-label">Artist: </span>
                    <span className="details-value">{currentVideo.song_author}</span>
                </div>
                )}

                {currentVideo.duration_seconds && (
                    <div>
                        <span className="details-label">Duration: </span>
                        <span className="details-value">{formatDuration(currentVideo.duration_seconds)}</span>
                    </div>
                )}
            </div>

            <div>
                <div className="details-label mb-2">Description:</div>
                <p className="details-description mb-0">
                    {currentVideo.description || "No description provided."}
                </p>
            </div>
        </div>
    );
}