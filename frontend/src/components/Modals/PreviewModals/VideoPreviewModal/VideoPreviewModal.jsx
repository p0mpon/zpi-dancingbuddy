import React, {useEffect, useRef, useState} from 'react';
import {Button, Col, Modal, Row, Spinner, Tab, Tabs} from 'react-bootstrap';
import {Heart, HeartFill, PlayFill, XLg} from 'react-bootstrap-icons';
import {useVideo} from "../../../../context/VideoContext";
import {formatDate} from "../../../../utils/date_time_format";
import './VideoPreviewModal.css'
import {DIFFICULTY_OPTIONS, getOptionLabel} from "../../../../config/filters";
import {useAuth} from "../../../../context/AuthContext";
import {useVideoLikes} from "../../../../hooks/useVideoLikes";
import {useNavigate} from "react-router-dom";
import {getVideoStreamUrl} from "../../../../api/calls";

export default function VideoPreviewModal({switchToVideoView, tabs}) {
    const {user} = useAuth();
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState(tabs[0].eventKey);
    const {currentVideo, attempts, onCloseModal, updateVideoState} = useVideo();
    const {isLiked, isLiking, handleLikeClick} = useVideoLikes(currentVideo, updateVideoState);

    const [isVertical, setIsVertical] = useState(false);
    const [isStreamReady, setIsStreamReady] = useState(false);
    const [streamError, setStreamError] = useState(false);
    const videoRef = useRef(null);

    const streamUrl = currentVideo?.id ? getVideoStreamUrl(currentVideo.id) : null;

    useEffect(() => {
        setIsVertical(false);
        setIsStreamReady(false);
        setStreamError(false);

        if (videoRef.current && videoRef.current.readyState >= 2) {
            setIsStreamReady(true);
        }
    }, [streamUrl]);

    const handleLoadedMetadata = (e) => {
        const {videoWidth, videoHeight} = e.currentTarget;
        if (videoWidth && videoHeight) {
            setIsVertical(videoHeight > videoWidth);
        }
    };

    const handleStreamReady = () => {
        setIsStreamReady(true);
        setStreamError(false);
    };

    const handleStreamError = () => {
        setIsStreamReady(false);
        setStreamError(true);
    };

    const bestScore = attempts.length > 0
        ? Math.max(...attempts.filter((a) => a.status === 'done' && a.score != null).map((a) => a.score), -Infinity)
        : null;
    const bestAttempt = attempts.find((a) => a.score === bestScore) || (attempts.length > 0 ? attempts[0] : null);

    const switchToLogin = () => {
        navigate("/login", {
            state: {},
        });
    }

    return (
        <Modal
            show={true}
            onHide={onCloseModal}
            centered
            size="lg"
            dialogClassName="preview-modal-box"
            contentClassName="preview-modal-content rounded-4 overflow-hidden"
        >
            {currentVideo && (
                <>
                    <Modal.Header
                        className="preview-modal-header d-flex align-items-center justify-content-between px-4 pt-3 pb-3">
                        <div className="d-flex align-items-center gap-3 flex-wrap">
                            <h1 className="preview-modal-title mb-0 fw-bold">
                                {currentVideo.title}
                            </h1>
                            {currentVideo.difficulty && (
                                <span className="preview-difficulty-badge">
                                    {getOptionLabel(DIFFICULTY_OPTIONS, currentVideo.difficulty)}
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            className="preview-close-btn ms-auto"
                            onClick={onCloseModal}
                            aria-label="Close"
                        >
                            <XLg size={16} strokeWidth={2.2}/>
                        </button>
                    </Modal.Header>

                    <Modal.Body className="preview-modal-body p-0">
                        <Row className="preview-modal-row g-0">
                            <Col lg={8} className="preview-tabs-col d-flex flex-column px-4 pt-3 pb-4">
                                <Tabs
                                    id="preview-details"
                                    activeKey={activeTab}
                                    onSelect={(tab) => setActiveTab(tab)}
                                    className="preview-tabs mb-3 flex-shrink-0"
                                >
                                    {tabs.map(({eventKey, title, Component}) => (
                                        <Tab key={eventKey} eventKey={eventKey} title={title} tabClassName="tab-format">
                                            <Component/>
                                        </Tab>
                                    ))}
                                </Tabs>
                            </Col>

                            <Col lg={4} className="preview-sidebar-col d-flex flex-column px-4 pt-3 pb-4">
                                <div
                                    className={`ratio ${isVertical ? "ratio-9x16" : "ratio-16x9"
                                    } preview-video-box rounded-3 overflow-hidden mb-3 flex-shrink-0 bg-dark`}
                                >
                                    {streamUrl && !streamError && (
                                        <video
                                            key={streamUrl}
                                            ref={videoRef}
                                            src={streamUrl}
                                            controls
                                            autoPlay
                                            muted
                                            playsInline
                                            poster={currentVideo.thumbnail_url}
                                            onLoadedMetadata={handleLoadedMetadata}
                                            onLoadedData={handleStreamReady}
                                            onCanPlay={handleStreamReady}
                                            onPlaying={handleStreamReady}
                                            onError={handleStreamError}
                                            className={`w-100 h-100 preview-video-element ${
                                                isVertical ? "object-fit-contain" : "object-fit-cover"
                                            } ${isStreamReady ? "is-ready" : ""}`}
                                        />
                                    )}
                                    {!isStreamReady && !streamError && (
                                        <div
                                            className="preview-video-loader d-flex flex-column align-items-center justify-content-center gap-2"
                                            aria-live="polite"
                                        >
                                            <Spinner
                                                animation="border"
                                                role="status"
                                                className="preview-video-spinner"
                                            />
                                            <span className="preview-video-loader-text">Loading preview...</span>
                                        </div>
                                    )}
                                    {streamError && (
                                        <div className="preview-video-loader d-flex flex-column align-items-center justify-content-center text-center px-3">
                                            <span className="preview-video-loader-text">Preview unavailable</span>
                                        </div>
                                    )}
                                </div>

                                <div className="d-flex align-items-start justify-content-between mb-3">
                                    <button
                                        type="button"
                                        className="preview-like-btn p-0 border-0 bg-transparent"
                                        disabled={isLiking}
                                        aria-label={isLiked ? "Unlike video" : "Like video"}
                                        onClick={handleLikeClick}
                                    >
                                        {isLiked ? (
                                            <HeartFill size={22}/>
                                        ) : (
                                            <Heart size={22}/>
                                        )}
                                    </button>

                                    <div className="d-flex flex-column align-items-end gap-1 preview-stats">
                                        <span className="d-inline-flex align-items-center gap-2">
                                            {Number(currentVideo.likes_count || 0).toLocaleString()}
                                            <Heart size={14}/>
                                        </span>
                                        {currentVideo.times_played != null && (
                                            <span className="d-inline-flex align-items-center gap-2">
                                                {currentVideo.times_played}
                                                <PlayFill size={14}/>
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {bestAttempt && (
                                    <div className="mb-3">
                                        <div className="preview-score-label fw-semibold">
                                            Best score:
                                        </div>
                                        <div className="preview-score-value fw-bold">
                                            {bestAttempt.status === 'done' ? bestAttempt.score : "Processing"}
                                        </div>
                                        <div className="preview-score-date">
                                            {formatDate(bestAttempt.created_at)}
                                        </div>
                                    </div>
                                )}
                                <div className="mt-auto pt-3">
                                    <Button
                                        type="button"
                                        className="preview-practice-btn w-100 d-flex align-items-center justify-content-center gap-2"
                                        onClick={user?.username ? switchToVideoView : switchToLogin}
                                    >
                                        <PlayFill size={24} className="flex-shrink-0"/>
                                        {user?.username ? (
                                            <span>Practice!</span>
                                        ) : (
                                            <span>Login to Practice</span>
                                        )}
                                    </Button>
                                </div>
                            </Col>
                        </Row>
                    </Modal.Body>
                </>
            )}
        </Modal>
    );
}
