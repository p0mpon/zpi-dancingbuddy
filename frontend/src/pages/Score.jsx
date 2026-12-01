import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Spinner, Button, Badge } from 'react-bootstrap';
import {
    getPastDanceAttempt,
    getDanceAttemptStreamUrl,
    getVideoStreamUrl,
} from '../api/calls';

const ANALYSIS_POLL_INTERVAL_MS = 1500;
const NORMALIZATION_POLL_INTERVAL_MS = 1500;
const MAX_NORMALIZATION_POLLS = 20;
const MAX_VIDEO_RETRIES = 2;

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
        signal?.addEventListener('abort', onAbort, { once: true });
    });

const checkAttemptStreamReady = async (streamUrl, outerSignal) => {
    if (outerSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
        const response = await fetch(streamUrl, {
            credentials: 'include',
            cache: 'no-store',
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
        videoEl.addEventListener('seeked', finish, { once: true });
    });

function ScoreDeltaBadge({ delta }) {
    if (delta === null || !Number.isFinite(delta)) {
        return (
            <Badge bg="secondary" className="fs-6 px-3 py-2 rounded-pill">
                &mdash;
            </Badge>
        );
    }

    const rounded = Math.round(delta);
    const absPts = Math.abs(rounded);

    if (rounded > 0) {
        return (
            <Badge bg="success" className="fs-6 px-3 py-2 rounded-pill">
                &#9650; {absPts} pts
            </Badge>
        );
    }

    if (rounded < 0) {
        return (
            <Badge bg="danger" className="fs-6 px-3 py-2 rounded-pill">
                &#9660; {absPts} pts
            </Badge>
        );
    }

    return (
        <Badge bg="secondary" className="fs-6 px-3 py-2 rounded-pill">
            0 pts
        </Badge>
    );
}

export default function Score() {
    const { attemptId } = useParams();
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
                setScoreData(fetchedAttempt);
                setInstructorVideoUrl(refVideoId ? getVideoStreamUrl(refVideoId) : null);
                setIsLoading(false);

                if (fetchedAttempt.recording_url) {
                    const streamUrl = getDanceAttemptStreamUrl(attemptId);
                    await waitForNormalizedStream(streamUrl);
                } else {
                    setUserVideoUrl(null);
                    setIsNormalizingVideo(false);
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
                <Spinner animation="border" variant="primary" />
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

    const totalScore = Math.round(scoreData?.score ?? scoreData?.total_score ?? 0);
    const scoreColor = totalScore >= 80 ? 'text-success' : totalScore >= 50 ? 'text-warning' : 'text-danger';

    const diffFromPrevious = extractDeltaValue(scoreData, 'score_diff_previous');
    const diffFromBest = extractDeltaValue(scoreData, 'score_diff_best');

    const scoredFrames = getScoredFrames(scoreData);
    const activeFrame = scoredFrames.reduce((closest, frame) => {
        if (!closest) return frame;
        return Math.abs(frame.timestamp_sec - currentTime) < Math.abs(closest.timestamp_sec - currentTime)
            ? frame
            : closest;
    }, null);

    const controlsDisabled = isNormalizingVideo || (!userVideoUrl && !instructorVideoUrl);

    return (
        <div className="min-vh-100 bg-black text-light p-4 d-flex flex-column">
            <div className="container-fluid flex-grow-1 d-flex flex-column" style={{ maxWidth: '1400px' }}>
                <div className="d-flex justify-content-between align-items-center mb-4">
                    <Button
                        variant="outline-secondary"
                        size="sm"
                        className="rounded-pill px-3 text-light"
                        onClick={() => navigate('/')}
                    >
                        &larr; Back to Menu
                    </Button>
                    <span className="text-secondary small">Attempt on {attemptDate}</span>
                </div>

                <div className="bg-dark border border-secondary rounded-4 p-4 mb-4 shadow d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div>
                        <div className="text-secondary text-uppercase small fw-semibold tracking-wide">
                            Overall Score
                        </div>
                        <div className="d-flex align-items-baseline gap-2">
                            <span className={`display-4 fw-bold ${scoreColor}`}>{totalScore}</span>
                            <span className="fs-4 text-secondary">/ 100</span>
                        </div>
                    </div>

                    {activeFrame && (
                        <div className="text-md-center">
                            <div className="text-secondary text-uppercase small fw-semibold mb-1">
                                Nearest Keyframe ({activeFrame.timestamp_sec.toFixed(2)}s)
                            </div>
                            <div className="d-flex align-items-center justify-content-center gap-2">
                                <Badge bg="info" text="dark" className="fs-6 px-3 py-2 rounded-pill">
                                    Score: {Math.round(activeFrame.score*100)}
                                </Badge>
                                <Badge bg="secondary" className="fs-6 px-3 py-2 rounded-pill">
                                    Delay: {activeFrame.delay_sec >= 0 ? `+${activeFrame.delay_sec.toFixed(2)}s` : `${activeFrame.delay_sec.toFixed(2)}s`}
                                </Badge>
                            </div>
                        </div>
                    )}

                    <div className="d-flex align-items-center gap-4 text-md-end">
                        <div>
                            <div className="text-secondary text-uppercase small fw-semibold mb-1">
                                vs. Last Attempt
                            </div>
                            <ScoreDeltaBadge delta={diffFromPrevious} />
                        </div>
                        <div>
                            <div className="text-secondary text-uppercase small fw-semibold mb-1">
                                vs. Best Attempt
                            </div>
                            <ScoreDeltaBadge delta={diffFromBest} />
                        </div>
                    </div>
                </div>

                <div className="row g-4 flex-grow-1 mb-4">
                    <div className="col-lg-6 d-flex flex-column">
                        <div className="d-flex justify-content-between align-items-center mb-2 px-1">
                            <span className="fw-semibold text-light">Your Attempt</span>
                            <Badge bg="secondary" className="fw-normal">Camera</Badge>
                        </div>
                        <div
                            className="bg-dark border border-secondary rounded-4 flex-grow-1 position-relative overflow-hidden shadow-lg d-flex justify-content-center align-items-center"
                            style={{ minHeight: '360px' }}
                        >
                            {isNormalizingVideo ? (
                                <div className="text-center text-secondary d-flex flex-column align-items-center gap-2">
                                    <Spinner animation="border" variant="primary" size="sm" />
                                    <span>Preparing video for playback...</span>
                                </div>
                            ) : userVideoUrl && !userVideoError ? (
                                <video
                                    key={userVideoUrl}
                                    ref={userVideoRef}
                                    src={userVideoUrl}
                                    preload="auto"
                                    className="position-absolute w-100 h-100 object-fit-contain"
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
                            <span className="fw-semibold text-light">Instructor</span>
                            <Badge bg="primary" className="fw-normal">Reference</Badge>
                        </div>
                        <div
                            className="bg-dark border border-secondary rounded-4 flex-grow-1 position-relative overflow-hidden shadow-lg d-flex justify-content-center align-items-center"
                            style={{ minHeight: '360px' }}
                        >
                            {instructorVideoUrl && !instructorVideoError ? (
                                <video
                                    ref={instructorVideoRef}
                                    src={instructorVideoUrl}
                                    preload="auto"
                                    className="position-absolute w-100 h-100 object-fit-contain"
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

                <div className="d-flex justify-content-center pb-3">
                    <div className="bg-dark border border-secondary rounded-pill px-4 py-2 shadow-lg d-flex align-items-center gap-3">
                        <Button
                            variant="outline-light"
                            size="sm"
                            className="rounded-pill border-0 px-3 fs-5"
                            title="Back 1 second"
                            onClick={() => skipSeconds(-1)}
                            disabled={controlsDisabled}
                        >
                            &laquo;
                        </Button>

                        <Button
                            variant="outline-light"
                            size="sm"
                            className="rounded-pill border-0 px-3 fs-5"
                            title="Previous keyframe"
                            onClick={() => skipToKeyframe('prev')}
                            disabled={controlsDisabled || scoredFrames.length === 0}
                        >
                            &lsaquo;
                        </Button>

                        <Button
                            variant="primary"
                            size="sm"
                            className="rounded-pill px-3 fw-semibold"
                            onClick={togglePlayPause}
                            disabled={controlsDisabled}
                        >
                            {isPlaying ? 'Pause' : 'Play'}
                        </Button>

                        <div
                            className="bg-warning text-dark rounded-pill px-3 py-1 fw-bold font-monospace fs-5"
                            style={{ minWidth: '88px', textAlign: 'center' }}
                        >
                            {currentTime.toFixed(2)}s
                        </div>

                        <Button
                            variant="outline-light"
                            size="sm"
                            className="rounded-pill border-0 px-3 fs-5"
                            title="Next keyframe"
                            onClick={() => skipToKeyframe('next')}
                            disabled={controlsDisabled || scoredFrames.length === 0}
                        >
                            &rsaquo;
                        </Button>

                        <Button
                            variant="outline-light"
                            size="sm"
                            className="rounded-pill border-0 px-3 fs-5"
                            title="Forward 1 second"
                            onClick={() => skipSeconds(1)}
                            disabled={controlsDisabled}
                        >
                            &raquo;
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}