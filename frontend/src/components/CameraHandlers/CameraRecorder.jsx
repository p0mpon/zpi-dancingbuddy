import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle, useCallback } from 'react';
import usePoseAnalyzer from './PoseAnalyzer';

const CameraRecorder = forwardRef(({ onRecordingComplete, onCameraReady, onCameraError, onFrameAnalyzed, mirrorPose = true }, ref) => {
    const videoRef = useRef(null);
    const [isRecording, setIsRecording] = useState(false);
    const [isCameraReady, setIsCameraReady] = useState(false);

    const cameraStreamRef = useRef(null);
    const mediaRecorderRef = useRef(null);
    const recordedChunksRef = useRef([]);
    const jsonPayloadRef = useRef(null);
    const isDiscardingRef = useRef(false);

    const onRecordingCompleteRef = useRef(onRecordingComplete);
    const onCameraErrorRef = useRef(onCameraError);
    const onCameraReadyRef = useRef(onCameraReady);

    useEffect(() => {
        onRecordingCompleteRef.current = onRecordingComplete;
        onCameraErrorRef.current = onCameraError;
        onCameraReadyRef.current = onCameraReady;
    }, [onRecordingComplete, onCameraError, onCameraReady]);

    const handleAnalyzerError = useCallback((error) => onCameraErrorRef.current?.(error), []);

    const checkAndSubmit = useCallback(() => {
        if (isDiscardingRef.current) return;
        if (jsonPayloadRef.current && recordedChunksRef.current.length > 0) {
            const mimeType = mediaRecorderRef.current?.mimeType || 'video/webm';
            const videoBlob = new Blob(recordedChunksRef.current, { type: mimeType });

            onRecordingCompleteRef.current?.({
                frames: jsonPayloadRef.current,
                videoBlob
            });

            jsonPayloadRef.current = null;
            recordedChunksRef.current = [];
        }
    }, []);

    const handleAnalyzerComplete = useCallback((payload) => {
        if (isDiscardingRef.current) return;
        jsonPayloadRef.current = payload;
        checkAndSubmit();
    }, [checkAndSubmit]);

    const {
        isReady: isAnalyzerReady,
        startPreview,
        stopPreview,
        startRecording: startPoseRecording,
        stopRecording: stopPoseRecording,
        cancelRecording: cancelPoseRecording,
    } = usePoseAnalyzer(
        videoRef,
        handleAnalyzerComplete,
        handleAnalyzerError,
        onFrameAnalyzed,
        mirrorPose
    );

    useImperativeHandle(ref, () => ({
        startRecording: () => {
            if (!isCameraReady || !isAnalyzerReady) return;

            isDiscardingRef.current = false;
            recordedChunksRef.current = [];
            jsonPayloadRef.current = null;

            startPoseRecording();
            if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'inactive') {
                mediaRecorderRef.current.start();
            }

            setIsRecording(true);
        },
        stopRecording: () => {
            stopPoseRecording();
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            }
            setIsRecording(false);
        },
        cancelRecording: () => {
            isDiscardingRef.current = true;
            cancelPoseRecording();
            jsonPayloadRef.current = null;
            recordedChunksRef.current = [];
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            } else {
                isDiscardingRef.current = false;
            }
            setIsRecording(false);
        },
    }), [isAnalyzerReady, isCameraReady, startPoseRecording, stopPoseRecording, cancelPoseRecording]);

    useEffect(() => {
        if (isCameraReady && isAnalyzerReady) {
            startPreview();
            onCameraReadyRef.current?.();
        }
        return () => {
            stopPreview();
        };
    }, [isAnalyzerReady, isCameraReady, startPreview, stopPreview]);

    useEffect(() => {
        let disposed = false;

        navigator.mediaDevices.getUserMedia({
            video: { width: 1280, height: 720, facingMode: 'user' },
            audio: false,
        }).then(stream => {
            if (disposed) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            cameraStreamRef.current = stream;

            try {
                let options = { mimeType: 'video/webm' };
                if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8')) {
                    options = { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 500000 };
                } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
                    options = { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 500000 };
                }

                const mediaRecorder = new MediaRecorder(stream, options);

                mediaRecorder.ondataavailable = (event) => {
                    if (isDiscardingRef.current) return;
                    if (event.data && event.data.size > 0) {
                        recordedChunksRef.current.push(event.data);
                    }
                };
                mediaRecorder.onstop = () => {
                    if (isDiscardingRef.current) {
                        isDiscardingRef.current = false;
                        recordedChunksRef.current = [];
                        jsonPayloadRef.current = null;
                        return;
                    }
                    checkAndSubmit();
                };
                mediaRecorderRef.current = mediaRecorder;
            } catch (e) {
                console.error("MediaRecorder initialization failed:", e);
                onCameraErrorRef.current?.(e);
            }

            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                videoRef.current.onloadeddata = () => setIsCameraReady(true);
            }
        }).catch(error => {
            console.error('Failed to access camera:', error);
            onCameraErrorRef.current?.(error);
        });

        return () => {
            disposed = true;
            isDiscardingRef.current = true;
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            }
            cameraStreamRef.current?.getTracks().forEach(track => track.stop());
            cameraStreamRef.current = null;
        };
    }, [checkAndSubmit]);

    return (
        <div className="ratio ratio-16x9 bg-dark rounded-4 overflow-hidden border border-secondary shadow">
            <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`w-100 h-100 object-fit-contain ${isRecording ? 'border border-danger border-3' : ''}`}
                style={{ transform: 'scaleX(-1)' }}
            />
        </div>
    );
});

export default CameraRecorder;
