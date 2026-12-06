import React, {useEffect, useState} from "react";
import {useVideo} from "../../../context/VideoContext";
import {Alert, Button, Col, Form, Modal, Row, Spinner} from "react-bootstrap";
import {Pencil, XLg} from "react-bootstrap-icons";
import {DIFFICULTY_OPTIONS} from "../../../config/filters";
import {editVideo} from "../../../api/calls";
import "./VideoUpdateModals.css";

export default function EditorModal() {
    const {currentVideo, updateVideoState, onCloseModal, refreshVideo} = useVideo();

    const [draftVideo, setDraftVideo] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const [errorMessage, setErrorMessage] = useState(null);

    useEffect(() => {
        if (!currentVideo) {
            return;
        }

        if (!draftVideo || draftVideo?.id !== currentVideo.id) {
            setDraftVideo(structuredClone(currentVideo));
        }
    }, [draftVideo, currentVideo]);

    if (!draftVideo) {
        return null;
    }

    const hasUnsavedChanges = Boolean(
        currentVideo &&
        draftVideo &&
        (
            (draftVideo.title ?? "") !== (currentVideo.title ?? "") ||
            (draftVideo.song_title ?? "") !== (currentVideo.song_title ?? "") ||
            (draftVideo.song_author ?? "") !== (currentVideo.song_author ?? "") ||
            (draftVideo.description ?? "") !== (currentVideo.description ?? "") ||
            (draftVideo.difficulty ?? "") !== (currentVideo.difficulty ?? "")
        )
    );

    const handleEditSubmit = async (evt) => {
        evt.preventDefault();
        setIsSaving(true);
        setErrorMessage(null);

        const videoData = {
            title: draftVideo.title?.trim() ?? "",
            song_title: draftVideo.song_title ?? "",
            song_author: draftVideo.song_author ?? "",
            description: draftVideo.description ?? "",
            difficulty: draftVideo.difficulty !== "" ? draftVideo.difficulty : null,
        };

        try {
            await editVideo(currentVideo.id, videoData);
            updateVideoState(videoData);

            const freshVideo = await refreshVideo(currentVideo.id);
            if (freshVideo) {
                setDraftVideo(structuredClone(freshVideo));
            }
        } catch (err) {
            setErrorMessage(
                err?.response?.data?.message ||
                err?.response?.data?.detail ||
                err?.message ||
                "Failed to save changes."
            );
            console.error(err);
        } finally {
            setIsSaving(false);
        }
    };

    const handleDiscard = () => {
        if (currentVideo) {
            setDraftVideo(structuredClone(currentVideo));
        }
        setErrorMessage(null);
    };

    const handleThumbnailEdit = () => {
        // TODO: implement thumbnail upload
    };

    return (
        <Modal
            show={true}
            onHide={onCloseModal}
            centered
            size="lg"
            dialogClassName="editor-modal-box"
            contentClassName="editor-modal-content shadow-lg overflow-hidden"
        >
            <Modal.Header className="editor-modal-header d-flex align-items-center justify-content-between px-4 py-3">
                <h1 className="preview-modal-title mb-0 fw-bold text-truncate pe-3">
                    {currentVideo.title}
                </h1>
                <button
                    type="button"
                    className="preview-close-btn ms-auto flex-shrink-0"
                    onClick={onCloseModal}
                    aria-label="Close"
                >
                    <XLg size={16} strokeWidth={2.2}/>
                </button>
            </Modal.Header>

            {currentVideo && (
                <Modal.Body className="p-0">
                    <Row className="g-0">
                        <Col md={8} className="editor-left-col d-flex flex-column p-4">
                            <Form
                                id="editor-video-form"
                                onSubmit={handleEditSubmit}
                                className="editor-left-scroll"
                            >
                                <div className="d-flex flex-column gap-3">
                                    <Form.Group>
                                        <Form.Label htmlFor="video-title" className="fs-6 fw-semibold text-light">
                                            Video Title *
                                        </Form.Label>
                                        <Form.Control
                                            id="video-title"
                                            type="text"
                                            required
                                            placeholder="Title of your video..."
                                            value={draftVideo.title ?? ""}
                                            onChange={(e) =>
                                                setDraftVideo((prev) => ({
                                                    ...prev,
                                                    title: e.target.value,
                                                }))
                                            }
                                            className="app-input shadow-none"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="song-name" className="fs-6 fw-semibold text-light">
                                            Song name
                                        </Form.Label>
                                        <Form.Control
                                            id="song-name"
                                            type="text"
                                            placeholder="Song name..."
                                            value={draftVideo.song_title ?? ""}
                                            onChange={(e) =>
                                                setDraftVideo((prev) => ({
                                                    ...prev,
                                                    song_title: e.target.value,
                                                }))
                                            }
                                            className="app-input shadow-none"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="song-artist" className="fs-6 fw-semibold text-light">
                                            Song artist
                                        </Form.Label>
                                        <Form.Control
                                            id="song-artist"
                                            type="text"
                                            placeholder="Song artist..."
                                            value={draftVideo.song_author ?? ""}
                                            onChange={(e) =>
                                                setDraftVideo((prev) => ({
                                                    ...prev,
                                                    song_author: e.target.value,
                                                }))
                                            }
                                            className="app-input shadow-none"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="video-description" className="fs-6 fw-semibold text-light">
                                            Video description
                                        </Form.Label>
                                        <Form.Control
                                            id="video-description"
                                            as="textarea"
                                            rows={3}
                                            placeholder="Describe your video..."
                                            value={draftVideo.description ?? ""}
                                            onChange={(e) =>
                                                setDraftVideo((prev) => ({
                                                    ...prev,
                                                    description: e.target.value,
                                                }))
                                            }
                                            className="app-input shadow-none"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="difficulty" className="fs-6 fw-semibold text-light">
                                            Declared difficulty
                                        </Form.Label>
                                        <Form.Select
                                            id="difficulty"
                                            value={draftVideo.difficulty ?? ""}
                                            onChange={(e) =>
                                                setDraftVideo((prev) => ({
                                                    ...prev,
                                                    difficulty: e.target.value,
                                                }))
                                            }
                                            className="app-input shadow-none"
                                        >
                                            <option value="">Pick difficulty here</option>
                                            {DIFFICULTY_OPTIONS.map((option) => (
                                                <option key={option.key} value={option.key}>
                                                    {option.value}
                                                </option>
                                            ))}
                                        </Form.Select>
                                    </Form.Group>

                                    {errorMessage && (
                                        <Alert variant="danger" className="py-2 px-3 m-0 fs-6">
                                            {errorMessage}
                                        </Alert>
                                    )}
                                </div>
                            </Form>
                        </Col>

                        <Col md={4} className="d-flex flex-column align-items-center p-4">
                            <div
                                className="editor-thumbnail-wrapper ratio ratio-16x9 w-100"
                                onClick={handleThumbnailEdit}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        handleThumbnailEdit();
                                    }
                                }}
                                aria-label="Edit thumbnail"
                            >
                                {currentVideo.thumbnail_url ? (
                                    <img
                                        src={currentVideo.thumbnail_url}
                                        alt={currentVideo.title}
                                        className="editor-thumbnail-img"
                                    />
                                ) : (
                                    <div className="w-100 h-100 bg-dark"/>
                                )}
                                <div className="editor-thumbnail-overlay">
                                    <Pencil size={24}/>
                                </div>
                            </div>

                            <span className="thumbnail-subtitle small mt-2">
                                Thumbnail
                            </span>

                            <div className="mt-auto w-100 pt-4 d-flex flex-column justify-content-center gap-2">
                                <div className="d-flex flex-wrap gap-2 pt-2">
                                    {hasUnsavedChanges && (
                                        <Button
                                            className="editor-secondary-btn w-100"
                                            type="button"
                                            onClick={handleDiscard}
                                            disabled={isSaving}
                                        >
                                            Discard Changes
                                        </Button>
                                    )}
                                </div>
                                <Button
                                    type="submit"
                                    form="editor-video-form"
                                    disabled={isSaving || !hasUnsavedChanges}
                                    className="editor-primary-btn w-100"
                                >
                                    {isSaving ? (
                                        <>
                                            <Spinner animation="border" size="sm" className="me-2"/>
                                            <span>Saving Changes...</span>
                                        </>
                                    ) : (
                                        <span>Save Changes</span>
                                    )}
                                </Button>
                            </div>
                        </Col>
                    </Row>
                </Modal.Body>
            )}
        </Modal>
    );
}