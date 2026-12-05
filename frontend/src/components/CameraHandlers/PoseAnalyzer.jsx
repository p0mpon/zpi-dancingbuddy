import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

const MODEL_ASSET_URL =
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const WASM_PATH = '/mediapipe/wasm';
const TARGET_FPS = 30;
const ANGLE_EMA_TAU_SEC = 0.08;
const VELOCITY_EMA_TAU_SEC = 0.09;
const MIN_DT_SEC = 0.005;
const MAX_DT_SEC = 0.5;
const HIP_BASELINE_MAX_SAMPLES = 150;

const JOINT_CONFIG = {
    r_elbow: [12, 14, 16],
    l_elbow: [11, 13, 15],
    r_shoulder: [24, 12, 14],
    l_shoulder: [23, 11, 13],
    r_shoulder_horiz: [11, 12, 14],
    l_shoulder_horiz: [12, 11, 13],
    r_hip: [12, 24, 26],
    l_hip: [11, 23, 25],
    r_hip_horiz: [23, 24, 26],
    l_hip_horiz: [24, 23, 25],
    r_knee: [24, 26, 28],
    l_knee: [23, 25, 27],
    r_ankle: [26, 28, 32],
    l_ankle: [25, 27, 31],
    r_torso: [11, 12, 24],
    l_torso: [12, 11, 23],
};

// MediaPipe Pose left/right landmark index mapping for horizontal reflection
const MIRROR_LANDMARK_INDICES = [
    0,
    4, 5, 6,
    1, 2, 3,
    8, 7,
    10, 9,
    12, 11,
    14, 13,
    16, 15,
    18, 17,
    20, 19,
    22, 21,
    24, 23,
    26, 25,
    28, 27,
    30, 29,
    32, 31,
];

function mirrorLandmarks(landmarks, isWorld) {
    if (!landmarks) return null;
    return MIRROR_LANDMARK_INDICES.map((sourceIndex, targetIndex) => {
        const lm = landmarks[sourceIndex] || landmarks[targetIndex];
        if (!lm) return lm;
        return {
            ...lm,
            x: isWorld ? -lm.x : 1 - lm.x,
        };
    });
}

const round = (value, decimals) => Number(value.toFixed(decimals));

function computePercentile(values, percentile) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = (percentile / 100) * (sorted.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    if (lower === upper) return sorted[lower];
    const weight = index - lower;
    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

function calculateAngle(a, b, c) {
    const ba = [a.x - b.x, a.y - b.y, a.z - b.z];
    const bc = [c.x - b.x, c.y - b.y, c.z - b.z];
    const baLength = Math.hypot(...ba);
    const bcLength = Math.hypot(...bc);
    if (!baLength || !bcLength) return 0;

    const cosine = ba.reduce((sum, value, index) => sum + value * bc[index], 0) /
        (baLength * bcLength);
    return Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
}

export default function usePoseAnalyzer(videoRef, onRecordingComplete, onAnalyzerError, onFrameAnalyzed, mirrorPose = true) {
    const landmarkerRef = useRef(null);
    const animationFrameRef = useRef(null);

    const previewRef = useRef(false);
    const recordingRef = useRef(false);
    const mirrorPoseRef = useRef(mirrorPose);

    const rawPayloadRef = useRef([]);
    const lastValidWorldLandmarksRef = useRef(null);
    const lastValidImageLandmarksRef = useRef(null);

    const previousLiveFrameRef = useRef(null);
    const hipYHistoryRef = useRef([]);
    const recordingStartTimeRef = useRef(null);
    const previousFrameTimeRef = useRef(null);

    const onRecordingCompleteRef = useRef(onRecordingComplete);
    const onAnalyzerErrorRef = useRef(onAnalyzerError);
    const onFrameAnalyzedRef = useRef(onFrameAnalyzed);

    const [isReady, setIsReady] = useState(false);
    const [error, setError] = useState(null);

    // Just in case - update refs when callbacks change
    useEffect(() => {
        onRecordingCompleteRef.current = onRecordingComplete;
        onAnalyzerErrorRef.current = onAnalyzerError;
        onFrameAnalyzedRef.current = onFrameAnalyzed;
    }, [onRecordingComplete, onAnalyzerError, onFrameAnalyzed]);

    useEffect(() => {
        mirrorPoseRef.current = mirrorPose;
        previousLiveFrameRef.current = null;
    }, [mirrorPose]);

    // Initialize the MediaPipe PoseLandmarker in the background
    useEffect(() => {
        let disposed = false;

        const initialize = async () => {
            try {
                const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
                const landmarker = await PoseLandmarker.createFromOptions(vision, {
                    baseOptions: { modelAssetPath: MODEL_ASSET_URL },
                    runningMode: 'VIDEO',
                    numPoses: 1,
                    minPoseDetectionConfidence: 0.5,
                    minPosePresenceConfidence: 0.5,
                    minTrackingConfidence: 0.5,
                });
                if (disposed) {
                    landmarker.close();
                    return;
                }
                landmarkerRef.current = landmarker;
                setIsReady(true);
            } catch (initializationError) {
                console.error('Failed to initialize camera pose analysis:', initializationError);
                setError(initializationError);
                onAnalyzerErrorRef.current?.(initializationError);
            }
        };

        initialize();
        return () => {
            disposed = true;
            previewRef.current = false;
            recordingRef.current = false;
            if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
            landmarkerRef.current?.close();
            landmarkerRef.current = null;
        };
    }, []);

    const processFrame = useCallback((now) => {
        if (!previewRef.current || !videoRef.current || !landmarkerRef.current) return;
        if (videoRef.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
            animationFrameRef.current = requestAnimationFrame(processFrame);
            return;
        }

        const previousTime = previousFrameTimeRef.current;
        if (previousTime === null || now - previousTime >= 1000 / TARGET_FPS) {
            const elapsedSec = previousTime !== null ? (now - previousTime) / 1000 : 1 / TARGET_FPS;
            previousFrameTimeRef.current = now;

            const timestamp = recordingRef.current && recordingStartTimeRef.current
                ? Math.max(0, round((now - recordingStartTimeRef.current) / 1000, 4))
                : 0;

            const result = landmarkerRef.current.detectForVideo(videoRef.current, now);

            const rawWorldLandmarks = result.worldLandmarks?.[0] || null;
            const rawImageLandmarks = result.landmarks?.[0] || null;

            const worldLandmarks = mirrorPoseRef.current
                ? mirrorLandmarks(rawWorldLandmarks, true)
                : rawWorldLandmarks;
            const imageLandmarks = mirrorPoseRef.current
                ? mirrorLandmarks(rawImageLandmarks, false)
                : rawImageLandmarks;

            if (recordingRef.current && worldLandmarks && imageLandmarks) {
                lastValidWorldLandmarksRef.current = worldLandmarks;
                lastValidImageLandmarksRef.current = imageLandmarks;
            }

            const activeWorld = worldLandmarks || (recordingRef.current ? lastValidWorldLandmarksRef.current : null);
            const activeImage = imageLandmarks || (recordingRef.current ? lastValidImageLandmarksRef.current : null);

            // Forward fill dropped tracking frames with the last known good configuration for the payload
            if (recordingRef.current && activeWorld && activeImage) {
                rawPayloadRef.current.push({
                    timestamp,
                    world_landmarks: activeWorld.map(lm => [
                        round(lm.x, 4),
                        round(lm.y, 4),
                        round(lm.z, 4),
                        round(lm.visibility ?? 0, 4)
                    ]),
                    vis_landmarks: activeImage.map(lm => [
                        round(lm.x, 4),
                        round(lm.y, 4),
                        round(lm.z, 4),
                        round(lm.visibility ?? 0, 4)
                    ])
                });
            }

            if (worldLandmarks && onFrameAnalyzedRef.current) {
                const previousLiveFrame = previousLiveFrameRef.current;
                const joints = {};
                let visibleJointsCount = 0;

                const rawDt = previousLiveFrame && recordingRef.current
                    ? timestamp - previousLiveFrame.timestamp
                    : elapsedSec;
                const validDt = rawDt >= MIN_DT_SEC && rawDt <= MAX_DT_SEC ? rawDt : 0;

                // FPS-invariant EMA alphas so smoothing stays consistent across variable webcam FPS
                const smoothingDt = validDt > 0 ? validDt : 1 / TARGET_FPS;
                const angleAlpha = 1 - Math.exp(-smoothingDt / ANGLE_EMA_TAU_SEC);
                const velocityAlpha = 1 - Math.exp(-smoothingDt / VELOCITY_EMA_TAU_SEC);

                Object.entries(JOINT_CONFIG).forEach(([name, [aIndex, bIndex, cIndex]]) => {
                    const a = worldLandmarks[aIndex];
                    const b = worldLandmarks[bIndex];
                    const c = worldLandmarks[cIndex];

                    let visibility = 0;
                    let rawAngle = 0;

                    if (a && b && c) {
                        visibility = Math.min(a.visibility ?? 0, b.visibility ?? 0, c.visibility ?? 0);
                        rawAngle = calculateAngle(a, b, c);
                        if (visibility > 0.5) visibleJointsCount++;
                    }

                    const previousJoint = previousLiveFrame?.joints[name];
                    if (!a || !b || !c || visibility < 0.2) {
                        rawAngle = previousJoint ? previousJoint.angle : 0;
                    }

                    const angle = previousJoint
                        ? round((angleAlpha * rawAngle) + ((1 - angleAlpha) * previousJoint.angle), 2)
                        : round(rawAngle, 2);

                    const rawVelocity = previousJoint && recordingRef.current && validDt > 0
                        ? (angle - previousJoint.angle) / validDt
                        : 0;
                    const previousVelocity = previousJoint?.angular_velocity ?? 0;

                    const smoothedVelocity = previousJoint && recordingRef.current
                        ? round((velocityAlpha * rawVelocity) + ((1 - velocityAlpha) * previousVelocity), 2)
                        : 0;

                    joints[name] = {
                        angle,
                        angular_velocity: smoothedVelocity,
                        angular_acceleration: 0,
                        visibility: round(visibility, 4),
                    };
                });

                const totalConfiguredJoints = Object.keys(JOINT_CONFIG).length;

                // Enforce physical boundary checks for ankles in addition to joint confidence scores
                const leftAnkle2D = activeImage?.[27];
                const rightAnkle2D = activeImage?.[28];
                const anklesOnScreen = leftAnkle2D && rightAnkle2D
                    ? (leftAnkle2D.y < 0.98 && rightAnkle2D.y < 0.98)
                    : false;

                // Global Position Math for Live Scoring (matches backend floor-baseline relative hip_height)
                let hip_height = null;
                let hip_rotation = null;

                const nose2D = activeImage?.[0];
                const leftHip2D = activeImage?.[23];
                const rightHip2D = activeImage?.[24];

                if (nose2D && leftHip2D && rightHip2D && leftAnkle2D && rightAnkle2D) {
                    const midHipY = (leftHip2D.y + rightHip2D.y) / 2.0;
                    const bodyHeight = Math.max(leftAnkle2D.y, rightAnkle2D.y) - nose2D.y;
                    if (bodyHeight > 0.1) {
                        const hipYNorm = midHipY / bodyHeight;
                        if (hipYNorm > 0) {
                            const history = hipYHistoryRef.current;
                            history.push(hipYNorm);
                            if (history.length > HIP_BASELINE_MAX_SAMPLES) {
                                history.shift();
                            }
                            const floorBaselineY = computePercentile(history, 90);
                            hip_height = round(Math.max(0, floorBaselineY - hipYNorm), 4);
                        }
                    }
                }

                const leftHip3D = activeWorld?.[23];
                const rightHip3D = activeWorld?.[24];

                // Calculate body rotation using 3D world depth coordinates
                if (leftHip3D && rightHip3D) {
                    const dx = leftHip3D.x - rightHip3D.x;
                    const dz = leftHip3D.z - rightHip3D.z;
                    hip_rotation = round(Math.atan2(dz, dx) * (180 / Math.PI), 2);
                }

                const isFullyVisible = (visibleJointsCount === totalConfiguredJoints) && anklesOnScreen;

                const liveFrameData = { timestamp, joints, isFullyVisible, hip_height, hip_rotation };
                previousLiveFrameRef.current = liveFrameData;

                onFrameAnalyzedRef.current(liveFrameData);
            } else if (!worldLandmarks && onFrameAnalyzedRef.current) {
                onFrameAnalyzedRef.current({ isFullyVisible: false, joints: {} });
            }
        }

        animationFrameRef.current = requestAnimationFrame(processFrame);
    }, [videoRef]);

    // Preview for camera feed for the user to set up
    const startPreview = useCallback(() => {
        if (!videoRef.current || !landmarkerRef.current || !isReady || previewRef.current) return;
        hipYHistoryRef.current = [];
        previewRef.current = true;
        animationFrameRef.current = requestAnimationFrame(processFrame);
    }, [isReady, processFrame, videoRef]);

    const stopPreview = useCallback(() => {
        previewRef.current = false;
        hipYHistoryRef.current = [];
        if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    }, []);

    // Start recording pose data and video for the user
    const startRecording = useCallback(() => {
        if (!previewRef.current) return;
        rawPayloadRef.current = [];
        previousLiveFrameRef.current = null;
        recordingStartTimeRef.current = performance.now();
        previousFrameTimeRef.current = null;
        recordingRef.current = true;
    }, []);

    const stopRecording = useCallback(() => {
        recordingRef.current = false;

        const payload = [...rawPayloadRef.current];
        rawPayloadRef.current = [];
        lastValidWorldLandmarksRef.current = null;
        lastValidImageLandmarksRef.current = null;
        previousLiveFrameRef.current = null;
        recordingStartTimeRef.current = null;

        onRecordingCompleteRef.current?.(payload);
    }, []);

    const cancelRecording = useCallback(() => {
        recordingRef.current = false;
        rawPayloadRef.current = [];
        lastValidWorldLandmarksRef.current = null;
        lastValidImageLandmarksRef.current = null;
        previousLiveFrameRef.current = null;
        recordingStartTimeRef.current = null;
        previousFrameTimeRef.current = null;
    }, []);

    return { isReady, error, startPreview, stopPreview, startRecording, stopRecording, cancelRecording };
}
