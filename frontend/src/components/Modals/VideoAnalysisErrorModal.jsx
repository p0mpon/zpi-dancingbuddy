import React from "react";
import {Button, Modal} from "react-bootstrap";

const ANALYSIS_ERROR_MESSAGES = {
    1: "The uploaded video file could not be found.",
    2: "The video could not be read. Try uploading a playable video file.",
    3: "The video could not be converted to the required format.",
    4: "Video processing timed out. Please try again later.",
    5: "The video analysis failed. Please try again.",
    6: "No person was detected in the video.",
    99: "An unexpected error occurred while processing the video.",
};
const UNKNOWN_ANALYSIS_ERROR_MESSAGE = "The video could not be processed. Please try again.";

export default function VideoAnalysisErrorModal({video, onHide}) {
    return (
        <Modal show={Boolean(video)} onHide={onHide} centered>
            <Modal.Header closeButton>
                <Modal.Title>
                    {video?.analysis_status === "invalid"
                        ? "Video validation failed"
                        : "Video processing failed"}
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {ANALYSIS_ERROR_MESSAGES[video?.analysis_error_code]
                    || UNKNOWN_ANALYSIS_ERROR_MESSAGE}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" onClick={onHide}>
                    Close
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
