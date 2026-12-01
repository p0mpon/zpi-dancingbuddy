import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Button, Modal, Spinner} from 'react-bootstrap';
import {useLocation, useNavigate, useParams} from "react-router-dom";
import CameraRecorder from '../components/CameraHandlers/CameraRecorder';
import { postDanceAttempt, getVideoAnalysis, getDanceAttemptStatus } from "../api/calls";
import {
    LIVE_THRESHOLDS,
    compareLiveFrames,
    computeLiveActivityGate,
    getTimestampWeight,
} from '../components/CameraHandlers/LiveScoring';
import {VIDEO_FETCH_CONFIGS} from "../config/video_fetch_config";

// Adjust this value to change how long the "Perfect! / Great!" text stays on screen (in milliseconds)
const FEEDBACK_COOLDOWN_MS = 800;
const LIVE_BUFFER_RETENTION_SEC = 1.5;
const LIVE_OFFSET_MIN_SEC = -0.30;
const LIVE_OFFSET_MAX_SEC = 0.40;
const LIVE_OFFSET_EMA_ALPHA = 0.2;

export default function Practice() {
    const { id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();

    const config = VIDEO_FETCH_CONFIGS.user_specific;
    const {getVideoDetails, getFullVideo} = config;

    const referenceVideoRef = useRef(null);
    const cameraRecorderRef = useRef(null);
    const feedbackOverlayRef = useRef(null);
    const hasStartedRecordingRef = useRef(false);

    // Sliding window buffer & alignment refs
    const liveFrameBufferRef = useRef([]);
    const nextChoreoIndexRef = useRef(0);
    const estimatedOffsetRef = useRef(0.0);
    const matchedPairsRef = useRef([]);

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

    const [referenceAnalysis, setReferenceAnalysis] = useState(null);
    const [pendingAttemptId, setPendingAttemptId] = useState(null);

    const [currentVideo, setCurrentVideo] = useState(location.state?.currentVideo || null);
    const videoId = currentVideo?.id || (id ? Number(id) : null);

    useEffect(() => {
        practiceStateRef.current = practiceState;
    }, [practiceState]);

    useEffect(() => {
        if (!videoId) return;
        let isSubscribed = true;
        let timeoutId;
        let createdBlobUrl = null;

        const evaluateStatus = async (status) => {
            const currentStatus = status?.toLowerCase();

            if (currentStatus === 'done') {
                try {
                    const data = await getVideoAnalysis(videoId);
                    if (isSubscribed) setReferenceAnalysis(data);
                } catch (err) {
                    console.error("Failed to load reference analysis", err);
                    if (isSubscribed) setStatusError("Failed to download analysis data.");
                }
            } else if (currentStatus === 'processing' || currentStatus === 'pending') {
                timeoutId = setTimeout(pollStatus, 3000);
            } else if (currentStatus === 'failed') {
                if (isSubscribed) setStatusError("Video analysis failed on the server. Cannot practice this video.");
            }
        };

        const pollStatus = async () => {
            try {
                const videoDetails = await getVideoDetails(videoId);
                if (!isSubscribed) return;

                await evaluateStatus(videoDetails.analysis_status);
            } catch (err) {
                console.error("Failed to fetch video details", err);
                if (isSubscribed) setStatusError("Failed to check video status.");
            }
        };

        const loadVideoAndCheckStatus = async () => {
            try {
                const fullVideo = await getFullVideo(videoId);
                if (!isSubscribed) {
                    if (fullVideo?.file?.startsWith('blob:')) URL.revokeObjectURL(fullVideo.file);
                    return;
                }

                createdBlobUrl = fullVideo?.file?.startsWith('blob:') ? fullVideo.file : null;
                setCurrentVideo(fullVideo);
                await evaluateStatus(fullVideo.analysis_status);
            } catch (err) {
                console.error("Failed to load full video", err);
                if (isSubscribed) setStatusError("Failed to load video file.");
            }
        };

        loadVideoAndCheckStatus();

        return () => {
            isSubscribed = false;
            if (timeoutId) clearTimeout(timeoutId);
            if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
        };
    }, [videoId]);

    const resetReferenceVideo = useCallback(() => {
        hasStartedRecordingRef.current = false;
        if (referenceVideoRef.current) {
            referenceVideoRef.current.pause();
            referenceVideoRef.current.currentTime = 0;
        }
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
            if (cancelled || hasStartedRecordingRef.current) return;
            hasStartedRecordingRef.current = true;
            practiceStateRef.current = 'recording';
            setState('recording');
            cameraRecorderRef.current?.startRecording();
        };

        videoEl.addEventListener('playing', beginRecordingOnPlay, { once: true });
        videoEl.currentTime = 0;
        videoEl.play().catch((err) => {
            if (cancelled) return;
            videoEl.removeEventListener('playing', beginRecordingOnPlay);
            console.error("Failed to play reference video:", err);
            setStatusError("Failed to start reference video playback. Please try again.");
            resetReferenceVideo();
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
        setCountdown(3);
        setState('positioning');
        liveFrameBufferRef.current = [];
        nextChoreoIndexRef.current = 0;
        estimatedOffsetRef.current = 0.0;
        matchedPairsRef.current = [];

        intervalScoreSumRef.current = 0;
        intervalWeightSumRef.current = 0;
        feedbackCooldownRef.current = false;
        if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
        if (feedbackOverlayRef.current) feedbackOverlayRef.current.innerText = "";

        debugLossAccumulatorRef.current = { angle: 0, velocity: 0, acceleration: 0, hipHeight: 0, hipRotation: 0 };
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

                    let bestWeightedScore = -Infinity;
                    let bestBreakdown = null;
                    let bestFrame = null;
                    let bestDelay = 0;

                    for (const userFrame of framesInWindow) {
                        const result = compareLiveFrames(choreoFrame, userFrame);
                        const delay = userFrame.timestamp - choreoFrame.timestamp_sec;
                        const weightedScore = result.score * getTimestampWeight(delay - estimatedOffset);

                        if (weightedScore > bestWeightedScore) {
                            bestWeightedScore = weightedScore;
                            bestBreakdown = result.breakdown;
                            bestFrame = userFrame;
                            bestDelay = delay;
                        }
                    }

                    if (bestFrame) {
                        matchedPairsRef.current.push({
                            baseFrame: choreoFrame,
                            userFrame: bestFrame,
                        });

                        const clampedDelay = Math.max(
                            LIVE_OFFSET_MIN_SEC,
                            Math.min(LIVE_OFFSET_MAX_SEC, bestDelay)
                        );
                        estimatedOffsetRef.current =
                            (1 - LIVE_OFFSET_EMA_ALPHA) * estimatedOffsetRef.current +
                            LIVE_OFFSET_EMA_ALPHA * clampedDelay;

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
                                const averageScore = rawAverage * activityGate;

                                let newFeedback = "";
                                if (averageScore >= 0.85) newFeedback = "Perfect!";
                                else if (averageScore >= 0.70) newFeedback = "Great!";
                                else if (averageScore >= 0.50) newFeedback = "Good";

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
        setState('processing');
        if (cameraRecorderRef.current) cameraRecorderRef.current.stopRecording();
        if (feedbackOverlayRef.current) feedbackOverlayRef.current.innerText = "";
    };

    const handleRecordingSubmission = useCallback(async ({ frames, videoBlob }) => {
        if (!videoId) return;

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
            const response = await postDanceAttempt(videoId, frames, videoBlob);
            const attemptStatus = response?.status?.toLowerCase();

            if (attemptStatus === 'done') {
                navigate(`/score/${response.id}`);
            } else if (attemptStatus === 'failed') {
                setStatusError("Dance analysis failed on the server. Please try again.");
                resetReferenceVideo();
                setState('idle');
            } else if (response?.id) {
                setPendingAttemptId(response.id);
            } else {
                throw new Error("Unexpected response when submitting dance attempt.");
            }
        } catch (error) {
            console.error("Failed to submit practice attempt:", error);
            const detail = error.response?.data?.detail;
            setStatusError(detail || "Failed to submit your practice attempt. Please try again.");
            resetReferenceVideo();
            setState('idle');
        }
    }, [videoId, navigate, resetReferenceVideo]);

    if (!videoId) return <div className="p-5 text-danger">Video not found!</div>;
    if (!currentVideo && statusError) return <div className="p-5 text-danger">{statusError}</div>;
    if (!currentVideo) {
        return (
            <div className="vh-100 bg-black d-flex justify-content-center align-items-center">
                <Spinner animation="border" variant="primary" />
            </div>
        );
    }

    return (
        <div className="position-relative w-100 bg-black overflow-hidden rounded-bottom-4" style={{ height: '100vh' }}>
            <video
                ref={referenceVideoRef}
                src={currentVideo.file}
                poster={currentVideo.thumbnail || currentVideo.thumbnail_url}
                preload="auto"
                className="w-100 h-100 object-fit-contain"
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
                <div className="position-absolute top-0 start-0 w-100 h-100 d-flex justify-content-center align-items-center bg-dark bg-opacity-75 z-3">
                    <div className="text-center text-white">
                        <Spinner animation="border" style={{ width: '5rem', height: '5rem' }} className="mb-4 text-primary" />
                        <h2 className="fw-bold">Processing your dance...</h2>
                    </div>
                </div>
            )}

            <Modal
                show={practiceState === 'idle'}
                backdrop="static"
                keyboard={false}
                centered
                contentClassName="bg-black text-light border border-secondary rounded-4 shadow-lg"
            >
                <Modal.Header>
                    <Modal.Title className="fw-bold">{currentVideo.title}</Modal.Title>
                </Modal.Header>
                <Modal.Body className="text-center py-5">
                    {statusError ? (
                        <div className="alert alert-danger mb-4 text-start" style={{ fontSize: '0.9rem' }}>
                            <strong>Error:</strong> <br/>
                            {statusError}
                        </div>
                    ) : (
                        <h5 className="mb-4">Get into position!</h5>
                    )}

                    <Button
                        variant="primary"
                        size="lg"
                        className="px-5 rounded-pill shadow-sm"
                        onClick={handleStartPractice}
                        disabled={!isCameraReady || !referenceAnalysis}
                    >
                        {cameraError ? (
                            <span className="text-danger">Camera unavailable. Check permissions.</span>
                        ) : isCameraReady && referenceAnalysis ? (
                            'Start Practice'
                        ) : (
                            <>
                                <Spinner size="sm" className="me-2"/>
                                {isCameraReady ? 'Analyzing video on server...' : 'Initializing Camera...'}
                            </>
                        )}
                    </Button>
                </Modal.Body>
                <Modal.Footer className="border-0 justify-content-center pb-4">
                    <Button variant="link" className="text-secondary text-decoration-none" onClick={() => navigate(-1)}>
                        Cancel & go back
                    </Button>
                </Modal.Footer>
            </Modal>
        </div>
    );
}
