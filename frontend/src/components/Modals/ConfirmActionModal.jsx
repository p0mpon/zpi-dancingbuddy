import React from "react";
import {Alert, Button, Modal, Spinner} from "react-bootstrap";

export default function ConfirmActionModal({show, details, onConfirm, onCancel, isSubmitting = false, error }) {
    if (!details) return null;

    return (
        <Modal show={show} onHide={onCancel} centered>
            <Modal.Header closeButton={!isSubmitting}>
                <Modal.Title>{details.title}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {details.body}
                {error && (
                    <Alert variant="danger" className="mt-3 mb-0">
                        {error}
                    </Alert>
                )}</Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>
                    Cancel
                </Button>
                <Button
                    variant={details.variant || "primary"}
                    onClick={onConfirm}
                    disabled={isSubmitting}
                >
                    {isSubmitting ? <Spinner animation="border" size="sm"/> : details.confirmText}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}