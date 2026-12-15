import React, {useEffect, useState} from 'react';
import {Alert, Button, Col, Form, Modal, Row, Spinner} from 'react-bootstrap';
import {CheckCircleFill, Pencil, XLg} from 'react-bootstrap-icons';
import {uploadNewVideo} from "../../../api/calls";
import {DIFFICULTY_OPTIONS} from "../../../config/filters";
import "./VideoUpdateModals.css";

export function VideoUploadModal({show, onClose, onUploadSuccess}) {
    const [uploadForm, setUploadForm] = useState({
        title: "",
        song_title: "",
        song_author: "",
        description: "",
        difficulty: "",
        videoFile: null,
    });

    const [isUploading, setIsUploading] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");
    const [uploadSuccessMsg, setUploadSuccessMsg] = useState("");

    const [isVisible, setIsVisible] = useState(false);

    useEffect(() => {
        if (!uploadSuccessMsg) {
            setIsVisible(false);
            return;
        }

        setIsVisible(true);

        const fadeTimer = setTimeout(() => {
            setIsVisible(false);
        }, 4000);

        const clearTimer = setTimeout(() => {
            setUploadSuccessMsg("");
        }, 4500);

        return () => {
            clearTimeout(fadeTimer);
            clearTimeout(clearTimer);
        };
    }, [uploadSuccessMsg]);

    async function handleUploadSubmit(e) {
        e.preventDefault();

        if (!uploadForm.videoFile) {
            setErrorMessage("Please select a video file to upload.");
            return;
        }

        setIsUploading(true);
        setErrorMessage("");

        try {
            const data = new FormData();
            data.append("title", uploadForm.title);
            data.append("song_title", uploadForm.song_title);
            data.append("song_author", uploadForm.song_author);
            data.append("description", uploadForm.description);
            data.append("difficulty", uploadForm.difficulty);
            data.append("file", uploadForm.videoFile);

            console.log(data);

            const response = await uploadNewVideo(data);
            console.log("response", response);

            setUploadSuccessMsg("Video uploaded successfully! Beginning analysis...");

            setUploadForm({
                title: "",
                song_title: "",
                song_author: "",
                description: "",
                difficulty: "",
                videoFile: null
            });

            onUploadSuccess?.();

            onClose();

        } catch (err) {
            setErrorMessage("Failed to upload video. Please check your network.");
        } finally {
            setIsUploading(false);
        }
    }

    return (
        <>
            {uploadSuccessMsg && (
                <div
                    className="position-fixed bottom-0 end-0 p-3"
                    style={{
                        zIndex: 1080,
                        opacity: isVisible ? 1 : 0,
                        transition: "opacity 0.5s ease-out",
                        pointerEvents: isVisible ? "auto" : "none",
                    }}
                >
                    <Alert
                        variant="success"
                        onClose={() => setUploadSuccessMsg("")}
                        dismissible
                        className="shadow-lg d-flex align-items-center gap-2 mb-0"
                    >
                        <CheckCircleFill size={24}/>
                        <span>{uploadSuccessMsg}</span>
                    </Alert>
                </div>
            )}

            <Modal
                show={show}
                onHide={onClose}
                centered
                size="lg"
                dialogClassName="editor-modal-box"
                contentClassName="editor-modal-content shadow-lg overflow-hidden"
            >
                <Modal.Header
                    className="editor-modal-header d-flex align-items-center justify-content-between px-4 py-3">
                    <h1 className="preview-modal-title mb-0 fw-bold text-truncate pe-3">
                        Upload New Video
                    </h1>
                    <button
                        type="button"
                        className="preview-close-btn ms-auto flex-shrink-0"
                        onClick={onClose}
                        aria-label="Close"
                    >
                        <XLg size={16} strokeWidth={2.2}/>
                    </button>
                </Modal.Header>

                <Modal.Body className="p-0">
                    <Row className="g-0">
                        <Col md={8} className="editor-left-col d-flex flex-column p-4">
                            <Form
                                id="upload-video-form"
                                onSubmit={handleUploadSubmit}
                                className="editor-left-scroll"
                            >
                                <div className="d-flex flex-column gap-3">
                                    <Form.Group>
                                        <Form.Label htmlFor="video-title" className="fs-6 fw-semibold text-light">Video
                                            title *</Form.Label>
                                        <Form.Control
                                            id="video-title"
                                            type="text"
                                            required
                                            placeholder="Title of your video..."
                                            value={uploadForm.title}
                                            onChange={(e) => setUploadForm({...uploadForm, title: e.target.value})}
                                            className="app-input"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="song-name" className="fs-6 fw-semibold text-light">Song
                                            name</Form.Label>
                                        <Form.Control
                                            id="song-name"
                                            type="text"
                                            placeholder="Song name..."
                                            value={uploadForm.song_title}
                                            onChange={(e) => setUploadForm({...uploadForm, song_title: e.target.value})}
                                            className="app-input"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="song-artist" className="fs-6 fw-semibold text-light">Song
                                            artist</Form.Label>
                                        <Form.Control
                                            id="song-artist"
                                            type="text"
                                            placeholder="Song artist..."
                                            value={uploadForm.song_author}
                                            onChange={(e) => setUploadForm({
                                                ...uploadForm,
                                                song_author: e.target.value
                                            })}
                                            className="app-input"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="video-description" className="fs-6 fw-semibold text-light">Video
                                            description</Form.Label>
                                        <Form.Control
                                            id="video-description"
                                            as="textarea"
                                            rows={3}
                                            placeholder="Describe your video..."
                                            value={uploadForm.description}
                                            onChange={(e) => setUploadForm({
                                                ...uploadForm,
                                                description: e.target.value
                                            })}
                                            className="app-input"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="video-file" className="fs-6 fw-semibold text-light">
                                            Video File (.mp4, .mov, .webm) *
                                        </Form.Label>
                                        <Form.Control
                                            id="video-file"
                                            type="file"
                                            required
                                            accept="video/*"
                                            onChange={(e) => setUploadForm({
                                                ...uploadForm,
                                                videoFile: e.target.files[0]
                                            })}
                                            className="app-input fs-6"
                                        />
                                    </Form.Group>

                                    <Form.Group>
                                        <Form.Label htmlFor="difficulty" className="fs-6 fw-semibold text-light">Declared
                                            difficulty</Form.Label>
                                        <Form.Select
                                            id="difficulty"
                                            value={uploadForm.difficulty}
                                            onChange={(e) => setUploadForm({...uploadForm, difficulty: e.target.value})}
                                            aria-label="Difficulty selector"
                                            className="app-input"
                                        >
                                            <option value="">Pick difficulty here</option>
                                            {DIFFICULTY_OPTIONS.map(option => (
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
                                onClick={() => {
                                    // TODO: implement thumbnail upload
                                }}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        // TODO: implement thumbnail upload
                                    }
                                }}
                                aria-label="Edit thumbnail"
                            >
                                <div className="w-100 h-100 bg-dark"/>
                                <div className="editor-thumbnail-overlay">
                                    <Pencil size={24}/>
                                </div>
                            </div>

                            <span className="thumbnail-subtitle small mt-2">
                                Thumbnail
                            </span>

                            <div className="mt-auto w-100 pt-4 d-flex justify-content-center">
                                <Button
                                    type="submit"
                                    form="upload-video-form"
                                    disabled={isUploading}
                                    className="editor-primary-btn w-100"
                                >
                                    {isUploading ? (
                                        <>
                                            <Spinner animation="border" size="sm" className="me-2"/>
                                            <span>Uploading...</span>
                                        </>
                                    ) : (
                                        <span>Publish Video</span>
                                    )}
                                </Button>
                            </div>
                        </Col>
                    </Row>
                </Modal.Body>
            </Modal>
        </>
    );
}