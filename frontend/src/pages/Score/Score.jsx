import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useNavigate, useParams} from 'react-router-dom';
import {Button, Spinner} from 'react-bootstrap';
import {getDanceAttemptStreamUrl, getPastDanceAttempt, getVideoStreamUrl} from '../../api/calls';
import './Score.css';
import {getEndScore} from "../../config/dance_scoring";

const ANALYSIS_POLL_INTERVAL_MS = 1500;
const NORMALIZATION_POLL_INTERVAL_MS = 500;
const MAX_NORMALIZATION_POLLS = 30;
const STALE_UNNORMALIZED_MS = 2 * 60 * 1000;
const MAX_VIDEO_RETRIES = 2;
const TIMING_TOLERANCE_SEC = 0.15;

const sleep = (ms, signal) =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, {once: true});
    });

const checkAttemptStreamReady = async (streamUrl, outerSignal) => {
    if (outerSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, {once: true});

    try {
        const response = await fetch(streamUrl, {
            credentials: 'include',
            cache: 'no-store',
            headers: { Range: 'bytes=0-0' },
            signal: controller.signal,
        });
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const status = response.status;
        const ok = response.ok;
        controller.abort();
        return {
            ok,
            status,
            isMp4: contentType.includes('video/mp4'),
        };
    } finally {
        outerSignal?.removeEventListener('abort', onOuterAbort);
    }
};

const isStaleUnnormalizedAttempt = (attempt) => {
    if (attempt?.is_normalized !== false || !attempt?.created_at) return false;
    const createdAtMs = Date.parse(attempt.created_at);
    return Number.isFinite(createdAtMs) && Date.now() - createdAtMs > STALE_UNNORMALIZED_MS;
};

// Extract the instructor video identifier across possible attempt payload shapes
const extractRefVideoId = (payload) =>
    payload?.reference_video_id ||
    payload?.reference_video?.id ||
    payload?.reference_video ||
    payload?.video_id ||
    payload?.video?.id ||
    payload?.video ||
    null;

// Read a numeric delta field directly from the attempt payload
const extractDeltaValue = (payload, key) => {
    if (!payload || typeof payload !== 'object') return null;
    const val = payload[key];
    if (val === undefined || val === null || val === '') return null;
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
};

// Normalize and sort ScoredFrame entries from score_details
const getScoredFrames = (data) => {
    const rawFrames = Array.isArray(data?.score_details)
        ? data.score_details
        : Array.isArray(data?.score_details?.frames)
            ? data.score_details.frames
            : Array.isArray(data?.frames)
                ? data.frames
                : [];

    return rawFrames
        .filter((f) => Number.isFinite(Number(f?.timestamp_sec)))
        .map((f) => ({
            ...f,
            timestamp_sec: Number(f.timestamp_sec),
        }))
        .sort((a, b) => a.timestamp_sec - b.timestamp_sec);
};

const getScoreTierClass = (score) => {
    const numericScore = Number(score);
    if (Number.isNaN(numericScore)) return 'score-tier--mid';
    if (numericScore >= getEndScore('perfect')) return 'score-tier--perfect';
    if (numericScore >= getEndScore('great')) return 'score-tier--high';
    if (numericScore >= getEndScore('good')) return 'score-tier--mid';
    return 'score-tier--low';
};

const isAtVideoEnd = (videoEl) =>
    Boolean(
        videoEl &&
        (videoEl.ended ||
            (Number.isFinite(videoEl.duration) &&
                videoEl.duration > 0 &&
                videoEl.currentTime >= videoEl.duration - 0.05))
    );

const waitForSeeked = (videoEl, timeoutMs = 1500) =>
    new Promise((resolve) => {
        if (!videoEl || videoEl.readyState < 1) return resolve();

        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            videoEl.removeEventListener('seeked', finish);
            clearTimeout(timer);
            resolve();
        };

        const timer = setTimeout(finish, timeoutMs);
        videoEl.addEventListener('seeked', finish, {once: true});
    });

function ScoreDeltaBadge({delta}) {
    if (delta === null || !Number.isFinite(delta)) {
        return <span className="delta-badge delta-badge--neutral">—</span>;
    }

    const rounded = Math.round(delta);
    const absPts = Math.abs(rounded);

    if (rounded > 0) {
        return (
            <span className="delta-badge delta-badge--pos">
                ▲ {absPts} pts
            </span>
        );
    }

    if (rounded < 0) {
        return (
            <span className="delta-badge delta-badge--neg">
                ▼ {absPts} pts
            </span>
        );
    }

    return <span className="delta-badge delta-badge--neutral">0 pts</span>;
}

export default function Score() {
    const {attemptId} = useParams();
    const navigate = useNavigate();

    const [scoreData, setScoreData] = useState(null);
    const [userVideoUrl, setUserVideoUrl] = useState(null);
    const [instructorVideoUrl, setInstructorVideoUrl] = useState(null);

    const [isLoading, setIsLoading] = useState(true);
    const [isNormalizingVideo, setIsNormalizingVideo] = useState(false);
    const [userVideoError, setUserVideoError] = useState(false);
    const [instructorVideoError, setInstructorVideoError] = useState(false);
    const [error, setError] = useState(null);
    const [currentTime, setCurrentTime] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);

    const userVideoRef = useRef(null);
    const instructorVideoRef = useRef(null);
    const userRetryCountRef = useRef(0);
    const retryTimeoutRef = useRef(null);

    useEffect(() => {
        if (!attemptId) {
            setError('Invalid attempt ID.');
            setIsLoading(false);
            return;
        }

        const abortController = new AbortController();
        let isMounted = true;

        setIsLoading(true);
        setError(null);
        setUserVideoUrl(null);
        setInstructorVideoUrl(null);
        setIsNormalizingVideo(false);
        setUserVideoError(false);
        setInstructorVideoError(false);
        setIsPlaying(false);
        setCurrentTime(0);
        userRetryCountRef.current = 0;

        const waitForNormalizedStream = async (streamUrl) => {
            try {
                for (let attempt = 0; attempt <= MAX_NORMALIZATION_POLLS; attempt++) {
                    if (!isMounted || abortController.signal.aborted) return;

                    const check = await checkAttemptStreamReady(streamUrl, abortController.signal);
                    if (!isMounted || abortController.signal.aborted) return;

                    if (check.status === 404) {
                        setUserVideoUrl(null);
                        setIsNormalizingVideo(false);
                        return;
                    }

                    if (!check.ok) {
                        // Fall back to direct URL if header probe got an unexpected HTTP error
                        setUserVideoUrl(streamUrl);
                        setIsNormalizingVideo(false);
                        return;
                    }

                    if (check.isMp4) {
                        setUserVideoUrl(attempt > 0 ? `${streamUrl}?t=${Date.now()}` : streamUrl);
                        setIsNormalizingVideo(false);
                        return;
                    }

                    // Backend is still normalizing raw recording into MP4
                    if (attempt === 0) {
                        setIsNormalizingVideo(true);
                    }

                    if (attempt < MAX_NORMALIZATION_POLLS) {
                        await sleep(NORMALIZATION_POLL_INTERVAL_MS, abortController.signal);
                    }
                }

                // Fallback if normalization timed out or failed on the backend
                if (isMounted) {
                    setUserVideoUrl(streamUrl);
                    setIsNormalizingVideo(false);
                }
            } catch (err) {
                if (err?.name === 'AbortError' || !isMounted) return;
                console.warn('Could not probe attempt stream readiness, falling back to direct stream:', err);
                if (isMounted) {
                    setUserVideoUrl(streamUrl);
                    setIsNormalizingVideo(false);
                }
            }
        };

        const initializeData = async () => {
            try {
                let fetchedAttempt = await getPastDanceAttempt(attemptId);
                while (
                    isMounted &&
                    !abortController.signal.aborted &&
                    (fetchedAttempt?.status === 'pending' || fetchedAttempt?.status === 'processing')
                    ) {
                    await sleep(ANALYSIS_POLL_INTERVAL_MS, abortController.signal);
                    fetchedAttempt = await getPastDanceAttempt(attemptId);
                }

                if (!isMounted || abortController.signal.aborted) return;

                if (!fetchedAttempt) {
                    setError('Dance attempt not found.');
                    setIsLoading(false);
                    return;
                }

                if (fetchedAttempt.status === 'failed') {
                    setError('Dance attempt analysis failed.');
                    setIsLoading(false);
                    return;
                }

                const refVideoId = extractRefVideoId(fetchedAttempt);
                const streamUrl = fetchedAttempt.recording_url
                    ? getDanceAttemptStreamUrl(attemptId)
                    : null;
                const canStreamImmediately =
                    Boolean(streamUrl) &&
                    (fetchedAttempt.is_normalized === true || isStaleUnnormalizedAttempt(fetchedAttempt));

                setScoreData(fetchedAttempt);
                setInstructorVideoUrl(refVideoId ? getVideoStreamUrl(refVideoId) : null);
                if (canStreamImmediately) {
                    setUserVideoUrl(streamUrl);
                    setIsNormalizingVideo(false);
                } else if (!streamUrl) {
                    setUserVideoUrl(null);
                    setIsNormalizingVideo(false);
                }
                setIsLoading(false);

                if (streamUrl && !canStreamImmediately) {
                    await waitForNormalizedStream(streamUrl);
                }
            } catch (err) {
                if (err?.name === 'AbortError' || !isMounted) return;
                console.error(err);
                if (isMounted) {
                    setError('Failed to load score data.');
                    setIsLoading(false);
                }
            }
        };

        initializeData();

        return () => {
            isMounted = false;
            abortController.abort();
            if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
        };
    }, [attemptId]);

    const handleUserVideoError = useCallback(() => {
        if (!attemptId) return;
        if (userRetryCountRef.current < MAX_VIDEO_RETRIES) {
            userRetryCountRef.current += 1;
            const streamUrl = getDanceAttemptStreamUrl(attemptId);
            if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
            retryTimeoutRef.current = setTimeout(() => {
                setUserVideoError(false);
                setUserVideoUrl(`${streamUrl}?t=${Date.now()}`);
            }, 1000);
        } else {
            setUserVideoError(true);
            setIsPlaying(false);
        }
    }, [attemptId]);

    const handleRetryUserVideo = useCallback(() => {
        if (!attemptId) return;
        userRetryCountRef.current = 0;
        setUserVideoError(false);
        setUserVideoUrl(`${getDanceAttemptStreamUrl(attemptId)}?t=${Date.now()}`);
    }, [attemptId]);

    const handleTimeUpdate = () => {
        const activeVid = userVideoRef.current || instructorVideoRef.current;
        if (activeVid && isPlaying) {
            setCurrentTime(activeVid.currentTime);
        }
    };

    const handleVideoEnded = () => {
        userVideoRef.current?.pause();
        instructorVideoRef.current?.pause();
        setIsPlaying(false);
    };

    const seekVideosToTime = async (newTime) => {
        const userVid = userVideoRef.current;
        const refVid = instructorVideoRef.current;
        if (!userVid && !refVid) return;

        const userDur = userVid?.duration;
        const refDur = refVid?.duration;
        const validUserDur = Number.isFinite(userDur) && userDur > 0 ? userDur : 0;
        const validRefDur = Number.isFinite(refDur) && refDur > 0 ? refDur : 0;
        const duration = validUserDur && validRefDur
            ? Math.min(validUserDur, validRefDur)
            : (validUserDur || validRefDur);
        const safeTime = duration > 0 ? Math.max(0, Math.min(newTime, duration)) : Math.max(0, newTime);

        const seekPromises = [];

        if (userVid && userVid.readyState >= 1 && Math.abs(userVid.currentTime - safeTime) > 0.01) {
            seekPromises.push(waitForSeeked(userVid));
            userVid.currentTime = safeTime;
        }

        if (refVid && refVid.readyState >= 1 && Math.abs(refVid.currentTime - safeTime) > 0.01) {
            seekPromises.push(waitForSeeked(refVid));
            refVid.currentTime = safeTime;
        }

        if (seekPromises.length > 0) {
            await Promise.all(seekPromises);
        }

        setCurrentTime(safeTime);
    };

    const togglePlayPause = async () => {
        const userVid = userVideoRef.current;
        const refVid = instructorVideoRef.current;
        if (!userVid && !refVid) return;

        if (isPlaying) {
            userVid?.pause();
            refVid?.pause();
            setIsPlaying(false);
        } else {
            try {
                if (isAtVideoEnd(userVid) || isAtVideoEnd(refVid)) {
                    await seekVideosToTime(0);
                }

                const results = await Promise.allSettled([
                    userVid ? userVid.play() : Promise.resolve(),
                    refVid ? refVid.play() : Promise.resolve(),
                ]);
                setIsPlaying(results.some((r) => r.status === 'fulfilled'));
            } catch (err) {
                console.error('Playback failed:', err);
                setIsPlaying(false);
            }
        }
    };

    const skipSeconds = async (seconds) => {
        const activeVid = userVideoRef.current || instructorVideoRef.current;
        const anchorTime = Number.isFinite(activeVid?.currentTime)
            ? activeVid.currentTime
            : currentTime;
        await seekVideosToTime(anchorTime + seconds);
    };

    const skipToKeyframe = async (direction) => {
        const frames = getScoredFrames(scoreData);
        const activeVid = userVideoRef.current || instructorVideoRef.current;
        if (frames.length === 0 || !activeVid) return;

        // Pause both videos so frame comparison stays frozen at the target keyframe
        userVideoRef.current?.pause();
        instructorVideoRef.current?.pause();
        setIsPlaying(false);

        const anchorTime = Number.isFinite(activeVid.currentTime)
            ? activeVid.currentTime
            : currentTime;

        let targetFrame = null;

        if (direction === 'next') {
            targetFrame = frames.find((f) => f.timestamp_sec > anchorTime + 0.05) || frames[frames.length - 1];
        } else if (direction === 'prev') {
            targetFrame = [...frames].reverse().find((f) => f.timestamp_sec < anchorTime - 0.05) || frames[0];
        }

        if (!targetFrame) return;
        await seekVideosToTime(targetFrame.timestamp_sec);
    };

    if (isLoading) {
        return (
            <div className="vh-100 bg-black d-flex justify-content-center align-items-center">
                <Spinner animation="border" variant="primary"/>
            </div>
        );
    }

    if (error) {
        return (
            <div className="vh-100 bg-black text-white d-flex flex-column justify-content-center align-items-center">
                <h3 className="mb-3">{error}</h3>
                <Button variant="outline-light" className="rounded-pill px-4" onClick={() => navigate('/')}>
                    Return to Menu
                </Button>
            </div>
        );
    }

    const attemptDate = scoreData?.created_at
        ? new Date(scoreData.created_at).toLocaleDateString()
        : new Date().toLocaleDateString();

    const refVideoId = extractRefVideoId(scoreData);
    const totalScore = Math.round(scoreData?.score ?? scoreData?.total_score ?? 0);
    const diffFromPrevious = extractDeltaValue(scoreData, 'score_diff_previous');
    // const diffFromBest = extractDeltaValue(scoreData, 'score_diff_best');

    const scoredFrames = getScoredFrames(scoreData);
    const activeFrame = scoredFrames.reduce((closest, frame) => {
        if (!closest) return frame;
        return Math.abs(frame.timestamp_sec - currentTime) < Math.abs(closest.timestamp_sec - currentTime)
            ? frame
            : closest;
    }, null);

    const controlsDisabled = isNormalizingVideo || (!userVideoUrl && !instructorVideoUrl);

    return (
        <div className="text-light p-4 d-flex flex-column attempt-page-wrapper">
            <div className="container-fluid flex-grow-1 d-flex flex-column" style={{maxWidth: '1400px'}}>
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <Button
                        size="sm"
                        className="back-pill-btn border-0 px-3 py-1 fw-medium"
                        onClick={() => navigate('/')}
                    >
                        ← Back to videos
                    </Button>
                    <span className="text-light opacity-75 small">Attempt on {attemptDate}</span>
                    {refVideoId && (
                        <Button
                            size="sm"
                            className="try-again-pill-btn border-0 px-3 py-1 fw-medium"
                            onClick={() => navigate(`/video/${refVideoId}`)}
                        >
                            ↻ Try again
                        </Button>
                    )}
                </div>

                <div className="main-glass-card flex-grow-1 d-flex flex-column justify-content-between p-4">
                    <div
                        className="stats-header-row d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3 px-2">
                        <div className="stats-col stats-col--left">
                            <div className="text-light opacity-75 small mb-1">
                                Overall score
                            </div>
                            <div className="d-flex align-items-baseline">
                                <span className={`overall-score-value fw-bold ${getScoreTierClass(totalScore)}`}>
                                    {totalScore}
                                </span>
                                <span className="fs-6 text-light opacity-75 ms-1">/100</span>
                            </div>
                        </div>

                        {activeFrame && (
                            <div
                                className="stats-col stats-col--center d-flex align-items-center justify-content-center gap-3">
                                <div className="stat-pill score-pill px-3 py-1 fw-medium">
                                    Score: {(activeFrame.score).toFixed(2)}
                                </div>
                                <div className="stat-pill status-pill px-3 py-1 fw-medium">
                                    {activeFrame.delay_sec > TIMING_TOLERANCE_SEC
                                        ? 'Too late!'
                                        : activeFrame.delay_sec < -TIMING_TOLERANCE_SEC
                                            ? 'Too early!'
                                            : 'On time!'}
                                </div>
                            </div>
                        )}

                        <div
                            className="stats-col stats-col--right d-flex align-items-center justify-content-end gap-4 text-end">
                            <div>
                                <div className="text-light opacity-75 small mb-1">
                                    Difference from last attempt
                                </div>
                                <ScoreDeltaBadge delta={diffFromPrevious}/>
                            </div>
                        </div>
                    </div>

                    <div className="row g-4 flex-grow-1 px-2 my-1">
                        <div className="col-lg-6 d-flex flex-column">
                            <div className="d-flex justify-content-between align-items-center mb-2 px-1">
                                <span className="video-header-label fw-semibold">Your Attempt</span>
                                <span className="video-header-badge">Camera</span>
                            </div>
                            <div
                                className="video-frame-box w-100 flex-grow-1 position-relative overflow-hidden d-flex justify-content-center align-items-center"
                                style={{minHeight: '360px'}}
                            >
                                {isNormalizingVideo ? (
                                    <div
                                        className="text-center text-secondary d-flex flex-column align-items-center gap-2">
                                        <Spinner animation="border" variant="light" size="sm"/>
                                        <span>Preparing video for playback...</span>
                                    </div>
                                ) : userVideoUrl && !userVideoError ? (
                                    <video
                                        key={userVideoUrl}
                                        ref={userVideoRef}
                                        src={userVideoUrl}
                                        preload="auto"
                                        className="position-absolute w-100 h-100 object-fit-contain"
                                        style={{ transform: 'scaleX(-1)' }}
                                        onTimeUpdate={handleTimeUpdate}
                                        onEnded={handleVideoEnded}
                                        onError={handleUserVideoError}
                                        playsInline
                                        muted
                                    />
                                ) : userVideoError ? (
                                    <div className="text-center d-flex flex-column align-items-center gap-2">
                                        <span className="text-secondary">User video unavailable</span>
                                        <Button
                                            variant="outline-light"
                                            size="sm"
                                            className="rounded-pill px-3"
                                            onClick={handleRetryUserVideo}
                                        >
                                            Retry
                                        </Button>
                                    </div>
                                ) : (
                                    <span className="text-secondary">User video unavailable</span>
                                )}
                            </div>
                        </div>

                        <div className="col-lg-6 d-flex flex-column">
                            <div className="d-flex justify-content-between align-items-center mb-2 px-1">
                                <span className="video-header-label fw-semibold">Video</span>
                                <div className="d-flex align-items-center gap-2">
                                    {scoreData?.is_mirrored && (
                                        <span className="video-header-badge video-header-badge--mirrored">Mirrored</span>
                                    )}
                                    <span className="video-header-badge video-header-badge--ref">Reference</span>
                                </div>
                            </div>
                            <div
                                className="video-frame-box w-100 flex-grow-1 position-relative overflow-hidden d-flex justify-content-center align-items-center"
                                style={{minHeight: '360px'}}
                            >
                                {instructorVideoUrl && !instructorVideoError ? (
                                    <video
                                        ref={instructorVideoRef}
                                        src={instructorVideoUrl}
                                        preload="auto"
                                        className="position-absolute w-100 h-100 object-fit-contain"
                                        style={{ transform: scoreData?.is_mirrored ? 'scaleX(-1)' : 'none' }}
                                        onTimeUpdate={handleTimeUpdate}
                                        onEnded={handleVideoEnded}
                                        onError={() => setInstructorVideoError(true)}
                                        playsInline
                                    />
                                ) : (
                                    <span className="text-secondary">Instructor video unavailable</span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="d-flex justify-content-center pt-3 pb-1">
                        <div className="playback-pill-bar px-4 py-2 d-flex align-items-center gap-3">
                            <button
                                type="button"
                                className="control-icon-btn"
                                title="Back 1 second"
                                onClick={() => skipSeconds(-1)}
                                disabled={controlsDisabled}
                            >
                                <svg width="32" height="22" viewBox="0 0 32 22" fill="none">
                                    <path
                                        d="M14.5 5.4 L6.4 10.1 Q4.8 11 6.4 11.9 L14.5 16.6 Q16 17.5 16 15.7 V6.3 Q16 4.5 14.5 5.4 Z"
                                        stroke="#22172b"
                                        strokeWidth="2.1"
                                        strokeLinejoin="round"
                                    />
                                    <path
                                        d="M25.5 5.4 L17.4 10.1 Q15.8 11 17.4 11.9 L25.5 16.6 Q27 17.5 27 15.7 V6.3 Q27 4.5 25.5 5.4 Z"
                                        stroke="#22172b"
                                        strokeWidth="2.1"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                            </button>

                            <button
                                type="button"
                                className="control-icon-btn"
                                title="Previous keyframe"
                                onClick={() => skipToKeyframe('prev')}
                                disabled={controlsDisabled || scoredFrames.length === 0}
                            >
                                <svg width="20" height="22" viewBox="0 0 20 22" fill="none">
                                    <path
                                        d="M14.5 5.4 L6.4 10.1 Q4.8 11 6.4 11.9 L14.5 16.6 Q16 17.5 16 15.7 V6.3 Q16 4.5 14.5 5.4 Z"
                                        stroke="#22172b"
                                        strokeWidth="2.1"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                            </button>

                            <button
                                type="button"
                                className="play-control-btn px-3 py-1 fw-medium"
                                onClick={togglePlayPause}
                                disabled={controlsDisabled}
                            >
                                {isPlaying ? 'Pause' : 'Play'}
                            </button>

                            <div className="time-readout-pill px-3 py-1 fw-medium">
                                {currentTime.toFixed(2)} s
                            </div>

                            <button
                                type="button"
                                className="control-icon-btn"
                                title="Next keyframe"
                                onClick={() => skipToKeyframe('next')}
                                disabled={controlsDisabled || scoredFrames.length === 0}
                            >
                                <svg width="20" height="22" viewBox="0 0 20 22" fill="none">
                                    <path
                                        d="M5.5 5.4 L13.6 10.1 Q15.2 11 13.6 11.9 L5.5 16.6 Q4 17.5 4 15.7 V6.3 Q4 4.5 5.5 5.4 Z"
                                        stroke="#22172b"
                                        strokeWidth="2.1"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                            </button>

                            <button
                                type="button"
                                className="control-icon-btn"
                                title="Forward 1 second"
                                onClick={() => skipSeconds(1)}
                                disabled={controlsDisabled}
                            >
                                <svg width="32" height="22" viewBox="0 0 32 22" fill="none">
                                    <path
                                        d="M6.5 5.4 L14.6 10.1 Q16.2 11 14.6 11.9 L6.5 16.6 Q5 17.5 5 15.7 V6.3 Q5 4.5 6.5 5.4 Z"
                                        stroke="#22172b"
                                        strokeWidth="2.1"
                                        strokeLinejoin="round"
                                    />
                                    <path
                                        d="M17.5 5.4 L25.6 10.1 Q27.2 11 25.6 11.9 L17.5 16.6 Q16 17.5 16 15.7 V6.3 Q16 4.5 17.5 5.4 Z"
                                        stroke="#22172b"
                                        strokeWidth="2.1"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
