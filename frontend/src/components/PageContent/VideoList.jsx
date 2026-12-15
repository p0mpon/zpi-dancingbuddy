import React, {useCallback, useEffect, useState} from 'react';
import {Button, Col, Row, Spinner} from 'react-bootstrap';
import {Film} from 'react-bootstrap-icons';
import {useNavigate, useOutletContext} from "react-router-dom";
import useInfiniteScroll from "../../hooks/useInfiniteScroll";
import {VIDEO_LIST_CONFIGS} from "../../config/video_list_config";
import useVideoListParams from "../../hooks/useVideoListParams";
import EditorModal from "../Modals/VideoUpdateModals/EditorModal";
import {VideoProvider} from "../../context/VideoContext";
import {useHashChange} from "../../hooks/useHashChange";
import VideoPreviewModal from "../Modals/PreviewModals/VideoPreviewModal/VideoPreviewModal";
import VideoAnalysisErrorModal from "../Modals/VideoAnalysisErrorModal";


export default function VideoList({mode}) {
    const config = VIDEO_LIST_CONFIGS[mode] || VIDEO_LIST_CONFIGS.general;
    const {fetchFunction, VideoCard} = config;
    const {refreshKey} = useOutletContext();

    const {query, sort, activeFilters, serializedParams, setQuery} = useVideoListParams();

    const navigate = useNavigate();

    const [videos, setVideos] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
    const [selectedVideo, setSelectedVideo] = useState(null);
    const [errorVideo, setErrorVideo] = useState(null);
    const [nextUrl, setNextUrl] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [editingVideo, setEditingVideo] = useState(null);

    const buildRequestParams = useCallback(
        (pageNextUrl = null) => ({
            searchQuery: query,
            ordering: sort,
            difficulty: activeFilters.difficulty,
            analysisStatus: activeFilters.analysis_status,
            visibility: activeFilters.visibility,
            nextUrl: pageNextUrl,
        }),
        [query, sort, activeFilters]
    );

    useEffect(() => {
        let cancelled = false;
        setIsLoading(true);
        setVideos([]);
        setNextUrl(null);

        fetchFunction(buildRequestParams(null))
            .then((data) => {
                if (cancelled) return;
                setVideos(data.results || []);
                setNextUrl(data.next || null);
                setTotalCount(data.count ?? 0);
            })
            .catch((err) => {
                if (!cancelled) console.error("Failed to load videos:", err);
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [fetchFunction, query, sort, serializedParams, refreshKey]);

    const fetchNextPage = useCallback(() => {
        if (!nextUrl) return Promise.resolve();

        return fetchFunction(buildRequestParams(nextUrl))
            .then((data) => {
                const newVideos = data.results || [];
                setVideos((prev) => {
                    const existingIds = new Set(prev.map((v) => v.id));
                    const uniqueNewVideos = newVideos.filter((v) => !existingIds.has(v.id));
                    return [...prev, ...uniqueNewVideos];
                });
                setNextUrl(data.next || null);
            })
            .catch(console.error);
    }, [nextUrl, fetchFunction, buildRequestParams]);

    const {loaderRef, isLoadingMore} = useInfiniteScroll(fetchNextPage, !!nextUrl);

    const syncFromHash = useCallback(() => {
        const hash = window.location.hash;

        if (hash.startsWith("#preview-")) {
            const videoId = Number(hash.replace("#preview-", ""));
            if (Number.isInteger(videoId)) {
                const match = videos.find((v) => String(v.id) === String(videoId)) || null;
                setSelectedVideo((prev) => {
                    if (match) return prev?.id === match.id && prev?.title ? prev : match;
                    return prev?.id === videoId ? prev : { id: videoId };
                });
            } else {
                setSelectedVideo(null);
            }
            setEditingVideo(null);
        } else if (hash.startsWith("#edit-")) {
            const videoId = Number(hash.replace("#edit-", ""));
            const match = Number.isInteger(videoId)
                ? videos.find((v) => String(v.id) === String(videoId)) || null
                : null;

            setEditingVideo((prev) => (prev?.id === match?.id ? prev : match));
            setSelectedVideo(null);
        } else {
            setSelectedVideo(null);
            setEditingVideo(null);
        }
    }, [videos]);

    useHashChange(syncFromHash);

    const resetSearch = () => setQuery("");

    const showPreview = (video) => {
        if (
            mode === "user_specific"
            && ["failed", "invalid"].includes(video.analysis_status)
        ) {
            setSelectedVideo(null);
            setErrorVideo(video);
            return;
        }

        setErrorVideo(null);
        window.location.hash = `preview-${video.id}`;
    };

    const closePreview = () => {
        window.history.pushState(null, "", window.location.pathname + window.location.search);
        setSelectedVideo(null);
    };

    const showEdit = (video) => {
        window.location.hash = `edit-${video.id}`;
    };

    const closeEdit = () => {
        window.history.pushState(null, "", window.location.pathname + window.location.search);
        setEditingVideo(null);
    };

    const handleVideoUpdated = useCallback((updatedVideo) => {
        setVideos((prev) =>
            prev.map((v) => (v.id === updatedVideo.id ? {...v, ...updatedVideo} : v))
        );
        setSelectedVideo((prev) =>
            prev && prev.id === updatedVideo.id ? {...prev, ...updatedVideo} : prev
        );
        setEditingVideo((prev) =>
            prev && prev.id === updatedVideo.id ? {...prev, ...updatedVideo} : prev
        );
    }, []);

    const handleVideoDeleted = useCallback((videoId) => {
        setVideos((prev) => prev.filter((v) => v.id !== videoId));
        setTotalCount((prev) => Math.max(0, prev - 1));
        setSelectedVideo((prev) => (prev && prev.id === videoId ? null : prev));
        setEditingVideo((prev) => (prev && prev.id === videoId ? null : prev));
        if (window.location.hash === `#preview-${videoId}`) {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
    }, []);

    const switchToVideo = () => {
        if (!selectedVideo) return;
        const videoInList = videos.find((v) => String(v.id) === String(selectedVideo.id));
        const videoState = videoInList || (selectedVideo.title ? selectedVideo : null);
        navigate("/video/" + selectedVideo.id, {
            state: videoState ? { currentVideo: videoState } : undefined,
        });
        setSelectedVideo(null);
    };

    return (
        <>
            {isLoading && videos.length === 0 ? (
                <div className="text-center py-5">
                    <Spinner animation="border" variant="light"/>
                </div>
            ) : videos.length === 0 ? (
                <div className="text-center py-5 bg-black rounded-4 border border-secondary p-4">
                    <div className="text-muted mb-3"><Film size={48}/></div>
                    <h5 className="text-light mb-1">No videos found</h5>
                    {query && (
                        <Button variant="outline-light" size="sm" className="mt-2" onClick={resetSearch}>
                            Reset search
                        </Button>
                    )}
                </div>
            ) : (
                <>
                    <Row xs={1} className="g-3">
                        {videos.map((video) => (
                            <Col key={video.id}>
                                <VideoCard
                                    mode={mode}
                                    video={video}
                                    showPreview={showPreview}
                                    onVideoUpdated={handleVideoUpdated}
                                    onVideoEdit={showEdit}
                                    onVideoDelete={handleVideoDeleted}
                                />
                            </Col>
                        ))}
                    </Row>
                    <div ref={loaderRef} className="text-center py-4">
                        {isLoadingMore && (
                            <div className="d-flex justify-content-center align-items-center gap-2 text-muted">
                                <Spinner animation="border" size="sm"/>
                                <span>Loading more videos...</span>
                            </div>
                        )}
                    </div>
                </>
            )}
            {selectedVideo && (
                <VideoProvider
                    mode={mode}
                    videoId={selectedVideo.id}
                    onVideoUpdated={handleVideoUpdated}
                    onVideoDelete={handleVideoDeleted}
                    onCloseModal={closePreview}>
                    <VideoPreviewModal
                        previewVideo={selectedVideo}
                        switchToVideoView={switchToVideo}
                        tabs={config.previewTabs}
                    />
                </VideoProvider>
            )}

            <VideoAnalysisErrorModal
                video={errorVideo}
                onHide={() => setErrorVideo(null)}
            />

            {editingVideo && (
                <VideoProvider
                    mode={'user_specific'}
                    videoId={editingVideo.id}
                    onVideoUpdated={handleVideoUpdated}
                    onVideoDelete={handleVideoDeleted}
                    onCloseModal={closeEdit}>
                    <EditorModal/>
                </VideoProvider>
            )}
        </>
    )
}
