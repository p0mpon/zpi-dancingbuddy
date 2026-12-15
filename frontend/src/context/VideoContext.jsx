import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {getAllDanceAttemptsForVideo, getDanceAttemptsForVideo, reanalyzeDanceAttempt,} from "../api/calls";
import {VIDEO_LIST_CONFIGS} from "../config/video_list_config";
import {useAuth} from "./AuthContext";

const VideoContext = createContext(null);
const ATTEMPTS_POLL_INTERVAL_MS = 2000;

export const VideoProvider = ({mode, videoId, onVideoUpdated, onVideoDelete, onCloseModal, children}) => {
    const {user} = useAuth();
    const [currentVideo, setCurrentVideo] = useState(null);

    const [attempts, setAttempts] = useState([]);
    const [nextAttemptsUrl, setNextAttemptsUrl] = useState(null);
    const [loadingAttempts, setLoadingAttempts] = useState(true);
    const [reanalyzingAll, setReanalyzingAll] = useState(false);
    const [reanalyzeProgress, setReanalyzeProgress] = useState({completed: 0, total: 0});
    const [reanalyzeError, setReanalyzeError] = useState(null);

    const config = VIDEO_LIST_CONFIGS[mode] || VIDEO_LIST_CONFIGS.general;
    const {getVideoDetails} = config;

    const attemptsRef = useRef(attempts);
    const videoIdRef = useRef(videoId);

    useEffect(() => {
        attemptsRef.current = attempts;
    }, [attempts]);

    useEffect(() => {
        videoIdRef.current = videoId;
    }, [videoId]);

    useEffect(() => {
        if (!videoId) return;
        let isMounted = true;
        setCurrentVideo(null);

        getVideoDetails(videoId)
            .then(video => {
                if (isMounted) setCurrentVideo(video);
            })
            .catch(err => console.error("Failed to fetch video details:", err));

        return () => {
            isMounted = false;
        };
    }, [videoId, getVideoDetails]);

    useEffect(() => {
        if (!videoId || !user?.username) {
            setAttempts([]);
            setNextAttemptsUrl(null);
            setLoadingAttempts(false);
            return;
        }
        let isMounted = true;
        setLoadingAttempts(true);
        setReanalyzingAll(false);
        setReanalyzeProgress({completed: 0, total: 0});
        setReanalyzeError(null);

        getDanceAttemptsForVideo(videoId)
            .then(data => {
                if (isMounted) {
                    setAttempts(data.results || []);
                    setNextAttemptsUrl(data.next);
                }
            })
            .catch(() => {
                if (isMounted) setAttempts([]);
            })
            .finally(() => {
                if (isMounted) setLoadingAttempts(false);
            });

        return () => {
            isMounted = false;
        };
    }, [videoId, getDanceAttemptsForVideo, user?.username]);

    const refreshVideo = useCallback(async (refreshedVideoId) => {
        const idToFetch = refreshedVideoId ?? currentVideo?.id;
        if (!idToFetch) return null;

        try {
            const video = await getVideoDetails(idToFetch);
            setCurrentVideo(video);
            onVideoUpdated?.(video);
            return video;
        } catch (err) {
            console.error("Failed to fetch video details:", err);
        }
    }, [currentVideo?.id, getVideoDetails, onVideoUpdated]);

    const refreshAttempts = useCallback(async ({loadAll = false} = {}) => {
        if (!videoId || !user?.username) return [];

        try {
            if (loadAll) {
                const allAttempts = await getAllDanceAttemptsForVideo(videoId);
                if (videoIdRef.current === videoId) {
                    setAttempts(allAttempts);
                    setNextAttemptsUrl(null);
                }
                return allAttempts;
            }

            const targetCount = Math.max(attemptsRef.current.length, 1);
            const collected = [];
            let nextUrl = null;
            let isFirstPage = true;

            while ((isFirstPage || nextUrl) && (isFirstPage || collected.length < targetCount)) {
                const data = await getDanceAttemptsForVideo(videoId, nextUrl);
                collected.push(...(data.results || []));
                nextUrl = data.next;
                isFirstPage = false;
            }

            const seen = new Set();
            const deduped = collected.filter((attempt) => {
                if (seen.has(attempt.id)) return false;
                seen.add(attempt.id);
                return true;
            });

            if (videoIdRef.current === videoId) {
                setAttempts(deduped);
                setNextAttemptsUrl(nextUrl);
            }
            return deduped;
        } catch (err) {
            console.error("Failed to refresh attempts:", err);
            return [];
        }
    }, [videoId, user?.username]);

    const fetchNextAttemptsPage = useCallback(() => {
        if (!nextAttemptsUrl || !videoId || !user?.username) return Promise.resolve();

        return getDanceAttemptsForVideo(videoId, nextAttemptsUrl)
            .then(data => {
                setAttempts(prev => [...prev, ...(data.results || [])]);
                setNextAttemptsUrl(data.next);
            })
            .catch(console.error);
    }, [videoId, nextAttemptsUrl, user?.username]);

    const updateVideoState = useCallback((updaterOrVideo) => {
        setCurrentVideo((prev) => {
            const next = typeof updaterOrVideo === "function"
                ? updaterOrVideo(prev)
                : updaterOrVideo;
            if (next) onVideoUpdated?.(next);
            return next;
        });
    }, [onVideoUpdated]);

    const notifyVideoDeleted = useCallback((deletedId) => {
        const idToRemove = deletedId ?? currentVideo?.id;
        if (!idToRemove) return;
        setCurrentVideo(null);
        onVideoDelete?.(idToRemove);
    }, [currentVideo?.id, onVideoDelete]);

    const reanalyzeAllAttempts = useCallback(async () => {
        if (!videoId || reanalyzingAll) return;

        setReanalyzingAll(true);
        setReanalyzeError(null);
        setReanalyzeProgress({completed: 0, total: 0});

        try {
            const allAttempts = await getAllDanceAttemptsForVideo(videoId);
            if (videoIdRef.current !== videoId) return;

            if (allAttempts.length === 0) {
                return;
            }

            setReanalyzeProgress({completed: 0, total: allAttempts.length});

            const updatedAttempts = [];
            let failedCount = 0;

            for (let i = 0; i < allAttempts.length; i++) {
                const attempt = allAttempts[i];
                try {
                    const updated = await reanalyzeDanceAttempt(attempt.id);
                    updatedAttempts.push(updated);
                } catch {
                    failedCount += 1;
                    updatedAttempts.push(attempt);
                }

                if (videoIdRef.current !== videoId) return;
                setReanalyzeProgress({completed: i + 1, total: allAttempts.length});
            }

            setAttempts(updatedAttempts);
            setNextAttemptsUrl(null);

            if (failedCount > 0) {
                setReanalyzeError(`Failed to queue reanalysis for ${failedCount} of ${allAttempts.length} attempts.`);
            }
        } catch (err) {
            console.error("Failed to reanalyze all attempts:", err);
            if (videoIdRef.current === videoId) {
                setReanalyzeError("Failed to start reanalysis. Please try again.");
            }
        } finally {
            if (videoIdRef.current === videoId) {
                setReanalyzingAll(false);
            }
        }
    }, [videoId, reanalyzingAll]);

    const hasPendingAttempts = attempts.some(
        attempt => attempt.status === 'pending' || attempt.status === 'processing'
    );

    useEffect(() => {
        if (!videoId || reanalyzingAll || !hasPendingAttempts) return;

        let cancelled = false;
        let timeoutId = null;

        const poll = async () => {
            await refreshAttempts();
            if (!cancelled) {
                timeoutId = setTimeout(poll, ATTEMPTS_POLL_INTERVAL_MS);
            }
        };

        timeoutId = setTimeout(poll, ATTEMPTS_POLL_INTERVAL_MS);

        return () => {
            cancelled = true;
            if (timeoutId) clearTimeout(timeoutId);
        };
    }, [videoId, reanalyzingAll, hasPendingAttempts, refreshAttempts]);

    return (
        <VideoContext.Provider value={{
            currentVideo,
            setCurrentVideo,
            updateVideoState,
            notifyVideoDeleted,
            onCloseModal,
            attempts,
            loadingAttempts,
            hasMoreAttempts: !!nextAttemptsUrl,
            fetchNextAttemptsPage,
            refreshAttempts,
            refreshVideo,
            reanalyzingAll,
            reanalyzeProgress,
            reanalyzeError,
            reanalyzeAllAttempts,
        }}>
            {children}
        </VideoContext.Provider>
    );
};

export const useVideo = () => useContext(VideoContext);
