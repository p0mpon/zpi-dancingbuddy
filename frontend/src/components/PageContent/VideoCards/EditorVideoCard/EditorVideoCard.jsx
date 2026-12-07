import ClassicVideoCard from "../ClassicVideoCard/ClassicVideoCard";
import React, {useState} from "react";
import {deleteVideo, privateVideo, publishVideo} from "../../../../api/calls";
import {Button, OverlayTrigger, Tooltip} from "react-bootstrap";
import ConfirmActionModal from "../../../Modals/ConfirmActionModal";
import './EditorVideoCard.css'

export default function EditorVideoCard({mode, video, showPreview, onVideoUpdated, onVideoEdit, onVideoDelete}) {
    const [pendingAction, setPendingAction] = useState(null); // null | { type: "visibility" } | { type: "discard" } | { type: "delete" }
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionError, setActionError] = useState(null);

    const isPrivate = video.visibility === "private";
    const isAnalysisFailed = ["failed", "invalid"].includes(video.analysis_status);
    const isAnalysisInProgress = ["processing", "pending"].includes(video.analysis_status);
    const modalDetails = getCardModalDetails(pendingAction, video);

    const publishBlockReason = isAnalysisFailed
        ? "Video processing failed."
        : isAnalysisInProgress
            ? "Wait for the analysis to finish before publishing."
            : !video.difficulty
                ? "A public video must have a difficulty."
                : null;
    const editBlockReason = isAnalysisFailed ? "Video processing failed." : null;

    const isPublishDisabled = isSubmitting || (isPrivate && Boolean(publishBlockReason));

    const handleOpenAction = (action) => {
        const actionType = typeof action === "string" ? action : action?.type;
        if (!actionType) return;
        setActionError(null);
        setPendingAction({type: actionType});
    };

    const handleConfirmAction = async () => {
        if (!pendingAction || !video?.id || isSubmitting) return;

        setIsSubmitting(true);
        setActionError(null);
        try {
            if (pendingAction.type === "visibility") {
                const updated = isPrivate ? await publishVideo(video.id) : await privateVideo(video.id);
                onVideoUpdated?.(updated ?? {...video, visibility: isPrivate ? "public" : "private"});
            } else if (pendingAction.type === "delete") {
                await deleteVideo(video.id);
                onVideoDelete?.(video.id);
            }
            setPendingAction(null);
        } catch (err) {
            const message =
                err?.response?.data?.detail ||
                err?.response?.data?.message ||
                (typeof err?.response?.data === "string" ? err.response.data : null) ||
                err?.message ||
                "This action conflicts with the video's current state.";
            setActionError(message);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCancelAction = () => {
        if (isSubmitting) return;
        setPendingAction(null);
    };


    function getCardModalDetails(pendingAction, video) {
        if (!pendingAction || !video) return null;

        const isPrivate = video.visibility === "private";

        switch (pendingAction.type) {
            case "visibility":
                return {
                    title: isPrivate ? "Publish video?" : "Make video private?",
                    body: isPrivate
                        ? "This video will become visible to others."
                        : "This video will be hidden from public view.",
                    confirmText: isPrivate ? "Publish" : "Make Private",
                    variant: isPrivate ? "success" : "warning",
                };
            case "delete":
                return {
                    title: "Delete video?",
                    body: `Are you sure you want to permanently delete "${video.title || "this video"}"? This cannot be undone.`,
                    confirmText: "Delete Video",
                    variant: "danger",
                };
            default:
                return null;
        }
    }

    const publishButton = (
        <Button
            type="button"
            variant="link"
            onClick={() => handleOpenAction({type: "visibility"})}
            disabled={isPublishDisabled}
            className="editor-action-btn editor-action-btn--publish"
        >
            <strong>{isPrivate ? "Publish" : "Hide"}</strong>
        </Button>
    );

    return (
        <>
            <div className="d-flex flex-row align-items-stretch gap-3">
                <div className="flex-grow-1 min-w-0">
                    <ClassicVideoCard
                        mode={mode}
                        video={video}
                        showPreview={showPreview}
                        onVideoUpdated={onVideoUpdated}
                    />
                </div>

                <div className="editor-action-col d-flex flex-column gap-2 flex-shrink-0">
                    {isPrivate && publishBlockReason ? (
                        <OverlayTrigger
                            placement="top"
                            overlay={
                                <Tooltip id={`publish-tooltip-${video.id}`}>
                                    {publishBlockReason}
                                </Tooltip>
                            }
                        >
                           {publishButton}
                        </OverlayTrigger>
                    ) : (
                        publishButton
                    )}

                    {editBlockReason ? (
                        <OverlayTrigger
                            placement="top"
                            overlay={
                                <Tooltip id={`edit-tooltip-${video.id}`}>
                                    {editBlockReason}
                                </Tooltip>
                            }
                        >
                            <Button
                                type="button"
                                variant="link"
                                onClick={() => onVideoEdit?.(video)}
                                disabled={isSubmitting || Boolean(editBlockReason)}
                                className="editor-action-btn editor-action-btn--edit"
                            >
                                <strong>Edit</strong>
                            </Button>
                        </OverlayTrigger>
                    ) : (
                        <Button
                            type="button"
                            variant="link"
                            onClick={() => onVideoEdit?.(video)}
                            disabled={isSubmitting}
                            className="editor-action-btn editor-action-btn--edit"
                        >
                            <strong>Edit</strong>
                        </Button>
                    )}

                    <Button
                        type="button"
                        variant="link"
                        onClick={() => handleOpenAction({ type: "delete" })}
                        disabled={isSubmitting}
                        className="editor-action-btn editor-action-btn--delete"
                    >
                        <strong>Delete</strong>
                    </Button>
                </div>

                <ConfirmActionModal
                    show={Boolean(pendingAction)}
                    details={modalDetails}
                    onConfirm={handleConfirmAction}
                    onCancel={handleCancelAction}
                    isSubmitting={isSubmitting}
                    error={actionError}
                />
            </div>
        </>
    );
}