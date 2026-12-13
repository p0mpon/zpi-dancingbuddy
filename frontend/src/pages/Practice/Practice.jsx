import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Button, Form, Modal, Spinner} from 'react-bootstrap';
import {useLocation, useNavigate, useParams} from "react-router-dom";
import CameraRecorder from '../../components/CameraHandlers/CameraRecorder';
import {
    getDanceAttemptStatus,
    getLibraryVideoDetails,
    getMyVideoDetails,
    getVideoAnalysis,
    getVideoStream,
    postDanceAttempt,
} from "../../api/calls";
import {
    applyScoreCurve,
    compareLiveFrames,
    computeLiveActivityGate,
    getTimestampWeight,
    LIVE_THRESHOLDS,
} from '../../components/CameraHandlers/LiveScoring';
import {SCORES_TABLE} from "../../config/dance_scoring";
import './Practice.css'

// Adjust this value to change how long the "Perfect! / Great!" text stays on screen (in milliseconds)
const FEEDBACK_COOLDOWN_MS = 800;
const LIVE_BUFFER_RETENTION_SEC = 1.5;
const LIVE_OFFSET_MIN_SEC = -0.30;
const LIVE_OFFSET_MAX_SEC = 0.40;
const LIVE_OFFSET_EMA_ALPHA = 0.2;
const LIVE_OFFSET_MIN_CONFIDENCE = 0.45;
const LIVE_MATCHED_PAIRS_RETENTION_SEC = 5.0;

function SegmentedRingLoader({label}) {
    return (
        <div className="d-flex flex-column align-items-center justify-content-center gap-3">
            <div className="practice-ring-spinner" role="status" aria-hidden="true"/>
            <div className="practice-status-label">{label}</div>
        </div>
    );
}

export default function Practice() {
    const { id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();

    const referenceVideoRef = useRef(null);
    const cameraRecorderRef = useRef(null);
    const feedbackOverlayRef = useRef(null);
    const hasStartedRecordingRef = useRef(false);
    const submissionTokenRef = useRef(0);

    // Sliding window buffer & alignment refs
    const liveFrameBufferRef = useRef([]);
    const nextChoreoIndexRef = useRef(0);
    const estimatedOffsetRef = useRef(0.0);
    const matchedPairsRef = useRef([]);
    const lastMatchedTimestampRef = useRef(-Infinity);
    const lastAlignedDelayRef = useRef(null);

    // Accumulators for averaging scores & UI throttling
    const intervalScoreSumRef = useRef(0);
    const intervalWeightSumRef = useRef(0);
    const feedbackCooldownRef = useRef(false);
    const feedbackTimeoutRef = useRef(null);

    // Debug Tracker
    const debugLossAccumulatorRef = useRef({ angle: 0, velocity: 0, acceleration: 0, hipHeight: 0, hipRotation: 0 });

    const [isCameraReady, setIsCameraReady] = useState(false);
    const [cameraError, setCameraError] = useState(null);
    const [statusError, setStatusError] = useState(null);

    const [practiceState, setState] = useState('idle');
    const practiceStateRef = useRef(practiceState);
    const [countdown, setCountdown] = useState(3);
    const [isMirrored, setIsMirrored] = useState(true);
    const isMirroredRef = useRef(isMirrored);

    const [referenceAnalysis, setReferenceAnalysis] = useState(null);
    const [isVideoAnalyzing, setIsVideoAnalyzing] = useState(false);
    const [videoFileUrl, setVideoFileUrl] = useState(null);
    const [pendingAttemptId, setPendingAttemptId] = useState(null);

    const [currentVideo, setCurrentVideo] = useState(location.state?.currentVideo || null);
    const videoId = currentVideo?.id || (id ? Number(id) : null);
    const isInitiallyPrivate = location.state?.currentVideo?.visibility?.toLowerCase() === 'private';

    useEffect(() => {
        practiceStateRef.current = practiceState;
    }, [practiceState]);

    useEffect(() => {
        isMirroredRef.current = isMirrored;
    }, [isMirrored]);

    useEffect(() => {
        return () => {
            submissionTokenRef.current += 1;
            if (feedbackTimeoutRef.current) {
                clearTimeout(feedbackTimeoutRef.current);
                feedbackTimeoutRef.current = null;
            }
        };
    }, []);

    useEffect(() => {
        if (!videoId) return;
        let isSubscribed = true;
        let timeoutId;
        let createdBlobUrl = null;

        setVideoFileUrl(null);
        setReferenceAnalysis(null);
        setIsVideoAnalyzing(false);
        setStatusError(null);

        const evaluateStatus = async (status) => {
            const currentStatus = status?.toLowerCase();

            if (currentStatus === 'done') {
                if (isSubscribed) setIsVideoAnalyzing(false);
                try {
                    const data = await getVideoAnalysis(videoId);
                    if (isSubscribed) setReferenceAnalysis(data);
                } catch (err) {
                    console.error("Failed to load reference analysis", err);
                    if (isSubscribed) setStatusError("Failed to download analysis data.");
                }
            } else if (currentStatus === 'processing' || currentStatus === 'pending') {
                if (isSubscribed) setIsVideoAnalyzing(true);
                timeoutId = setTimeout(pollStatus, 3000);
            } else if (currentStatus === 'failed' || currentStatus === 'invalid') {
                if (isSubscribed) {
                    setIsVideoAnalyzing(false);
                    setStatusError("Video analysis failed on the server. Cannot practice this video.");
                }
            }
        };

        const pollStatus = async () => {
            try {
                const videoDetails = await getMyVideoDetails(videoId);
                if (!isSubscribed) return;

                await evaluateStatus(videoDetails.analysis_status);
            } catch (err) {
                console.error("Failed to fetch video details", err);
                if (isSubscribed) {
                    setIsVideoAnalyzing(false);
                    setStatusError("Failed to check video status.");
                }
            }
        };

        const loadDetailsAndAnalysis = async () => {
            try {
                const videoDetails = isInitiallyPrivate
                    ? await getMyVideoDetails(videoId)
                    : await getLibraryVideoDetails(videoId);
                if (!isSubscribed) return;

                setCurrentVideo(videoDetails);

                const visibility = videoDetails.visibility?.toLowerCase();
                if (visibility === 'public') {
                    await evaluateStatus('done');
                } else if (videoDetails.analysis_status !== undefined) {
                    await evaluateStatus(videoDetails.analysis_status);
                } else {
                    await pollStatus();
                }
            } catch (err) {
                console.error("Failed to load video details", err);
                if (isSubscribed) {
                    setIsVideoAnalyzing(false);
                    setStatusError("Failed to load video details.");
                }
            }
        };

        const loadVideoStream = async () => {
            try {
                const blobUrl = await getVideoStream(videoId);
                if (!isSubscribed) {
                    if (blobUrl?.startsWith('blob:')) URL.revokeObjectURL(blobUrl);
                    return;
                }

                createdBlobUrl = blobUrl?.startsWith('blob:') ? blobUrl : null;
                setVideoFileUrl(blobUrl);
            } catch (err) {
                console.error("Failed to load video stream", err);
                if (isSubscribed) setStatusError("Failed to load video file.");
            }
        };

        loadDetailsAndAnalysis();
        loadVideoStream();

        return () => {
            isSubscribed = false;
            if (timeoutId) clearTimeout(timeoutId);
            if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
        };
    }, [videoId, isInitiallyPrivate]);

    const resetReferenceVideo = useCallback(() => {
        hasStartedRecordingRef.current = false;
        if (referenceVideoRef.current) {
            referenceVideoRef.current.pause();
            referenceVideoRef.current.currentTime = 0;
        }
    }, []);

    const resetPracticeSession = useCallback(() => {
        liveFrameBufferRef.current = [];
        nextChoreoIndexRef.current = 0;
        estimatedOffsetRef.current = 0.0;
        matchedPairsRef.current = [];
        lastMatchedTimestampRef.current = -Infinity;
        lastAlignedDelayRef.current = null;

        intervalScoreSumRef.current = 0;
        intervalWeightSumRef.current = 0;
        feedbackCooldownRef.current = false;
        if (feedbackTimeoutRef.current) {
            clearTimeout(feedbackTimeoutRef.current);
            feedbackTimeoutRef.current = null;
        }
        if (feedbackOverlayRef.current) {
            feedbackOverlayRef.current.innerText = "";
        }

        debugLossAccumulatorRef.current = {
            angle: 0,
            velocity: 0,
            acceleration: 0,
            hipHeight: 0,
            hipRotation: 0,
        };
    }, []);

    useEffect(() => {
        if (practiceState !== 'countdown') return;

        if (countdown > 0) {
            const timer = setTimeout(() => setCountdown(c => c - 1), 1000);
            return () => clearTimeout(timer);
        }

        const videoEl = referenceVideoRef.current;
        if (!videoEl) return;

        let cancelled = false;
        const beginRecordingOnPlay = () => {
            if (cancelled || hasStartedRecordingRef.current || practiceStateRef.current !== 'countdown') return;
            hasStartedRecordingRef.current = true;
            practiceStateRef.current = 'recording';
            setState('recording');
            cameraRecorderRef.current?.startRecording();
        };

        videoEl.addEventListener('playing', beginRecordingOnPlay, { once: true });
        videoEl.currentTime = 0;
        videoEl.play().catch((err) => {
            if (cancelled || practiceStateRef.current !== 'countdown') return;
            videoEl.removeEventListener('playing', beginRecordingOnPlay);
            console.error("Failed to play reference video:", err);
            setStatusError("Failed to start reference video playback. Please try again.");
            resetReferenceVideo();
            practiceStateRef.current = 'idle';
            setState('idle');
        });

        return () => {
            cancelled = true;
            videoEl.removeEventListener('playing', beginRecordingOnPlay);
        };
    }, [practiceState, countdown, resetReferenceVideo]);

    useEffect(() => {
        if (practiceState !== 'processing' || !pendingAttemptId) return;

        let isCancelled = false;
        let pollInterval = null;

        const checkStatus = async () => {
            try {
                const result = await getDanceAttemptStatus(pendingAttemptId);
                if (isCancelled) return;

                const status = result?.status?.toLowerCase();
                if (status === 'done') {
                    clearInterval(pollInterval);
                    navigate(`/score/${pendingAttemptId}`);
                } else if (status === 'failed') {
                    clearInterval(pollInterval);
                    console.error("Backend processing failed");
                    setStatusError("Dance analysis failed on the server. Please try again.");
                    setPendingAttemptId(null);
                    resetReferenceVideo();
                    practiceStateRef.current = 'idle';
                    setState('idle');
                }
            } catch (error) {
                console.error("Error polling score:", error);
            }
        };

        checkStatus();
        pollInterval = setInterval(checkStatus, 1500);

        return () => {
            isCancelled = true;
            if (pollInterval) clearInterval(pollInterval);
        };
    }, [practiceState, pendingAttemptId, navigate, resetReferenceVideo]);

    const handleStartPractice = () => {
        setStatusError(null);
        setPendingAttemptId(null);
        resetReferenceVideo();
        resetPracticeSession();
        setCountdown(3);
        practiceStateRef.current = 'positioning';
        setState('positioning');
    };

    const handleCameraReady = useCallback(() => {
        setIsCameraReady(true);
        setCameraError(null);
    }, []);

    const handleCameraError = useCallback((error) => {
        setCameraError(error);
    }, []);

    const handleFrameAnalyzed = useCallback((liveFrameData) => {
        if (practiceStateRef.current === 'positioning' && liveFrameData.isFullyVisible) {
            practiceStateRef.current = 'countdown';
            setState('countdown');
            return;
        }

        if (practiceStateRef.current === 'recording') {
            liveFrameBufferRef.current.push(liveFrameData);
            const currentTime = referenceVideoRef.current?.currentTime || liveFrameData.timestamp;

            while (
                liveFrameBufferRef.current.length > 0 &&
                liveFrameBufferRef.current[0].timestamp < currentTime - LIVE_BUFFER_RETENTION_SEC
            ) {
                liveFrameBufferRef.current.shift();
            }

            if (referenceAnalysis) {
                const windowRadius = LIVE_THRESHOLDS.TIMESTAMP_WINDOW_THRESHOLD;

                while (nextChoreoIndexRef.current < referenceAnalysis.length) {
                    const choreoFrame = referenceAnalysis[nextChoreoIndexRef.current];
                    const estimatedOffset = estimatedOffsetRef.current;
                    const targetTime = choreoFrame.timestamp_sec + estimatedOffset;
                    const windowEnd = targetTime + windowRadius;

                    if (currentTime <= windowEnd) {
                        break;
                    }

                    const framesInWindow = liveFrameBufferRef.current.filter(
                        f => Math.abs(f.timestamp - targetTime) <= windowRadius
                    );
                    const monotonicFrames = framesInWindow.filter(
                        f => f.timestamp >= lastMatchedTimestampRef.current
                    );
                    const candidateFrames = monotonicFrames.length > 0 ? monotonicFrames : framesInWindow;

                    let bestSelectionObjective = -Infinity;
                    let bestWeightedScore = -Infinity;
                    let bestBreakdown = null;
                    let bestFrame = null;
                    let bestDelay = 0;
                    let bestAlignedDelay = 0;

                    for (const userFrame of candidateFrames) {
                        const result = compareLiveFrames(choreoFrame, userFrame);
                        const delay = userFrame.timestamp - choreoFrame.timestamp_sec;
                        const alignedDelay = delay - estimatedOffset;
                        const weightedScore = result.score * getTimestampWeight(alignedDelay);

                        let jumpPenalty = 0;
                        if (lastAlignedDelayRef.current !== null) {
                            const delayJump = Math.abs(alignedDelay - lastAlignedDelayRef.current);
                            const excessJump = Math.max(0, delayJump - LIVE_THRESHOLDS.DELAY_JUMP_GRACE_SEC);
                            jumpPenalty = excessJump * LIVE_THRESHOLDS.DELAY_JUMP_PENALTY_PER_SEC;
                        }
                        const selectionObjective = weightedScore - jumpPenalty;

                        if (selectionObjective > bestSelectionObjective) {
                            bestSelectionObjective = selectionObjective;
                            bestWeightedScore = weightedScore;
                            bestBreakdown = result.breakdown;
                            bestFrame = userFrame;
                            bestDelay = delay;
                            bestAlignedDelay = alignedDelay;
                        }
                    }

                    if (bestFrame) {
                        lastMatchedTimestampRef.current = bestFrame.timestamp;
                        lastAlignedDelayRef.current = bestAlignedDelay;

                        matchedPairsRef.current.push({
                            baseFrame: choreoFrame,
                            userFrame: bestFrame,
                        });
                        const minRetainedTime = choreoFrame.timestamp_sec - LIVE_MATCHED_PAIRS_RETENTION_SEC;
                        while (
                            matchedPairsRef.current.length > 0 &&
                            matchedPairsRef.current[0].baseFrame.timestamp_sec < minRetainedTime
                        ) {
                            matchedPairsRef.current.shift();
                        }

                        if (bestWeightedScore >= LIVE_OFFSET_MIN_CONFIDENCE) {
                            const clampedDelay = Math.max(
                                LIVE_OFFSET_MIN_SEC,
                                Math.min(LIVE_OFFSET_MAX_SEC, bestDelay)
                            );
                            estimatedOffsetRef.current =
                                (1 - LIVE_OFFSET_EMA_ALPHA) * estimatedOffsetRef.current +
                                LIVE_OFFSET_EMA_ALPHA * clampedDelay;
                        }

                        const frameWeight = choreoFrame.frame_weight > 0 ? choreoFrame.frame_weight : 1.0;
                        intervalScoreSumRef.current += bestWeightedScore * frameWeight;
                        intervalWeightSumRef.current += frameWeight;

                        if (bestBreakdown) {
                            debugLossAccumulatorRef.current.angle += bestBreakdown.angle;
                            debugLossAccumulatorRef.current.velocity += bestBreakdown.velocity;
                            debugLossAccumulatorRef.current.acceleration += bestBreakdown.acceleration;
                            debugLossAccumulatorRef.current.hipHeight += bestBreakdown.hipHeight;
                            debugLossAccumulatorRef.current.hipRotation += bestBreakdown.hipRotation;
                        }

                        if (choreoFrame.audio_context.is_beat || choreoFrame.audio_context.is_onset) {
                            if (!feedbackCooldownRef.current && intervalWeightSumRef.current > 0) {
                                const rawAverage = intervalScoreSumRef.current / intervalWeightSumRef.current;
                                const activityGate = computeLiveActivityGate(matchedPairsRef.current);
                                const averageScore = applyScoreCurve(rawAverage * activityGate);

                                let newFeedback = "";

                                if (averageScore >= SCORES_TABLE.perfect) newFeedback = "Perfect!";
                                else if (averageScore >= SCORES_TABLE.great) newFeedback = "Great!";
                                else if (averageScore >= SCORES_TABLE.good) newFeedback = "Good";
                                else newFeedback = "Miss";

                                if (newFeedback !== "" && feedbackOverlayRef.current) {
                                    feedbackOverlayRef.current.innerText = newFeedback;

                                    feedbackOverlayRef.current.classList.remove('bounce-animation');
                                    void feedbackOverlayRef.current.offsetWidth;
                                    feedbackOverlayRef.current.className = `display-4 fw-bold text-white text-uppercase text-shadow bounce-animation`;

                                    feedbackCooldownRef.current = true;

                                    feedbackTimeoutRef.current = setTimeout(() => {
                                        if (feedbackOverlayRef.current) {
                                            feedbackOverlayRef.current.innerText = "";
                                        }
                                        feedbackCooldownRef.current = false;
                                    }, FEEDBACK_COOLDOWN_MS);
                                }
                            }

                            intervalScoreSumRef.current = 0;
                            intervalWeightSumRef.current = 0;
                        }
                    }

                    nextChoreoIndexRef.current++;
                }
            }
        }
    }, [referenceAnalysis]);

    const handleReferenceVideoEnded = () => {
        if (practiceStateRef.current !== 'recording') return;
        practiceStateRef.current = 'processing';
        setState('processing');
        if (cameraRecorderRef.current) cameraRecorderRef.current.stopRecording();
        if (feedbackOverlayRef.current) feedbackOverlayRef.current.innerText = "";
    };

    const handleRecordingSubmission = useCallback(async ({ frames, videoBlob }) => {
        if (!videoId || practiceStateRef.current !== 'processing') return;
        const submissionToken = submissionTokenRef.current;

        const losses = debugLossAccumulatorRef.current;
        console.log("========== LIVE SCORING DEBUG REPORT ==========");
        console.table(losses);
        const totalLoss = Object.values(losses).reduce((sum, val) => sum + val, 0);
        if (totalLoss > 0) {
            const maxLossParam = Object.keys(losses).reduce((a, b) => losses[a] > losses[b] ? a : b);
            console.log(`❌ BIGGEST SCORE KILLER: ${maxLossParam.toUpperCase()} (Total points lost: ${losses[maxLossParam].toFixed(2)})`);
        }
        console.log("================================================");

        try {
            const response = await postDanceAttempt(videoId, frames, videoBlob, isMirroredRef.current);
            if (submissionToken !== submissionTokenRef.current) return;

            const attemptStatus = response?.status?.toLowerCase();

            if (attemptStatus === 'done') {
                navigate(`/score/${response.id}`);
            } else if (attemptStatus === 'failed') {
                setStatusError("Dance analysis failed on the server. Please try again.");
                resetReferenceVideo();
                practiceStateRef.current = 'idle';
                setState('idle');
            } else if (response?.id) {
                setPendingAttemptId(response.id);
            } else {
                throw new Error("Unexpected response when submitting dance attempt.");
            }
        } catch (error) {
            if (submissionToken !== submissionTokenRef.current) return;
            console.error("Failed to submit practice attempt:", error);
            const detail = error.response?.data?.detail;
            setStatusError(detail || "Failed to submit your practice attempt. Please try again.");
            resetReferenceVideo();
            practiceStateRef.current = 'idle';
            setState('idle');
        }
    }, [videoId, navigate, resetReferenceVideo]);

    const handleExitClick = () => {
        submissionTokenRef.current += 1;
        cameraRecorderRef.current?.cancelRecording();
        resetReferenceVideo();
        resetPracticeSession();
        setPendingAttemptId(null);
        practiceStateRef.current = 'idle';
        navigate(videoId ? `/#preview-${videoId}` : '/');
    };

    const handleRestartClick = () => {
        submissionTokenRef.current += 1;
        cameraRecorderRef.current?.cancelRecording();
        resetReferenceVideo();
        resetPracticeSession();
        setStatusError(null);
        setPendingAttemptId(null);
        setCountdown(3);
        practiceStateRef.current = 'idle';
        setState('idle');
    };

    if (!videoId) return <div className="p-5 text-danger">Video not found!</div>;
    if (!currentVideo && statusError) return <div className="p-5 text-danger">{statusError}</div>;
    if (!currentVideo) {
        return (
            <div className="vh-100 d-flex justify-content-center align-items-center practice-status-overlay">
                <SegmentedRingLoader label="Loading dance..."/>
            </div>
        );
    }

    const isReadyToPractice =
        isCameraReady && Boolean(videoFileUrl) && Boolean(referenceAnalysis) && !statusError;

    const loadingButtonLabel = !isCameraReady
        ? 'Initializing Camera...'
        : isVideoAnalyzing
            ? 'Analyzing video on server...'
            : 'Loading video...';

    return (
        <div className="practice-page-wrapper rounded-bottom-4">
            <video
                ref={referenceVideoRef}
                src={videoFileUrl || undefined}
                poster={currentVideo.thumbnail || currentVideo.thumbnail_url}
                preload="auto"
                className="w-100 h-100 object-fit-contain"
                style={{ transform: isMirrored ? 'scaleX(-1)' : 'none' }}
                onEnded={handleReferenceVideoEnded}
                playsInline
            />

            {practiceState === 'recording' && (
                <div className="position-absolute top-0 start-50 translate-middle-x mt-5 z-3">
                    <span ref={feedbackOverlayRef} style={{ textShadow: '0 4px 10px rgba(0,0,0,0.8)' }} />
                </div>
            )}

            <div className="position-absolute top-0 end-0 m-4 z-2" style={{ width: '320px', maxWidth: '30vw' }}>
                <CameraRecorder
                    ref={cameraRecorderRef}
                    onCameraReady={handleCameraReady}
                    onCameraError={handleCameraError}
                    onFrameAnalyzed={handleFrameAnalyzed}
                    onRecordingComplete={handleRecordingSubmission}
                    mirrorPose={!isMirrored}
                />
            </div>

            {practiceState === 'positioning' && (
                <div className="position-absolute top-0 start-0 w-100 h-100 d-flex justify-content-center align-items-center bg-dark bg-opacity-75 z-3">
                    <h2 className="display-4 fw-bold text-white text-center px-4" style={{ textShadow: '0 4px 15px rgba(0,0,0,0.9)' }}>
                        Step back! <br/>
                        <span className="text-warning fs-3">Get your full body in frame to begin.</span>
                    </h2>
                </div>
            )}

            {practiceState === 'countdown' && (
                <div className="position-absolute top-0 start-0 w-100 h-100 d-flex justify-content-center align-items-center bg-dark bg-opacity-50 z-3">
                    <h1 className="display-1 text-white fw-bold" style={{ fontSize: '10rem', textShadow: '0 4px 20px rgba(0,0,0,0.8)' }}>
                        {countdown > 0 ? countdown : 'GO!'}
                    </h1>
                </div>
            )}

            {practiceState === 'processing' && (
                <div
                    className="position-absolute top-0 start-0 w-100 h-100 d-flex justify-content-center align-items-center practice-status-overlay">
                    <SegmentedRingLoader label="Grading your dance..."/>
                </div>
            )}

            <button
                type="button"
                className="practice-corner-btn practice-corner-btn--left"
                onClick={handleExitClick}
            >
                ← Exit dance
            </button>

            <button
                type="button"
                className="practice-corner-btn practice-corner-btn--right"
                onClick={handleRestartClick}
            >
                ↻ Restart dance
            </button>

            <Modal
                show={practiceState === 'idle'}
                backdrop="static"
                keyboard={false}
                centered
                className="practice-start-modal"
            >
                <Modal.Header>
                    <Modal.Title>{currentVideo.title}</Modal.Title>
                </Modal.Header>
                <Modal.Body className="text-center py-4 px-4">
                    {statusError ? (
                        <div className="alert alert-danger mb-4 text-start" style={{ fontSize: '0.9rem' }}>
                            <strong>Error:</strong> <br/>
                            {statusError}
                        </div>
                    ) : (
                        <h5 className="mb-4 fw-semibold">Get into position!</h5>
                    )}

                    <div className="d-flex justify-content-center mb-4">
                        <div className="practice-mirror-box rounded-3 px-4 py-3 text-start">
                            <Form.Check
                                type="switch"
                                id="mirror-dance-switch"
                                label="Mirror choreography"
                                checked={isMirrored}
                                onChange={(e) => setIsMirrored(e.target.checked)}
                                className="fw-semibold"
                            />
                            <div className="practice-mirror-hint small mt-1">
                                Flip the instructor video horizontally so movements match your camera view (recommended for unmirrored videos).
                            </div>
                        </div>
                    </div>

                    <Button
                        className="practice-start-btn shadow-sm"
                        onClick={handleStartPractice}
                        disabled={!isReadyToPractice}
                    >
                        {cameraError ? (
                            <span className="text-danger fs-6">Camera unavailable. Check permissions.</span>
                        ) : statusError ? (
                            <span className="text-danger fs-6">Video unavailable</span>
                        ) : isReadyToPractice ? (
                            'Start practice'
                        ) : (
                            <span className="fs-6 d-inline-flex align-items-center">
                                <Spinner size="sm" className="me-2"/>
                                {loadingButtonLabel}
                            </span>
                        )}
                    </Button>
                </Modal.Body>
                <Modal.Footer className="border-0 justify-content-center pt-0 pb-4">
                    <Button
                        variant="link"
                        className="practice-cancel-link"
                        onClick={handleExitClick}
                    >
                        Cancel & go back
                    </Button>
                </Modal.Footer>
            </Modal>
        </div>
    );
}
