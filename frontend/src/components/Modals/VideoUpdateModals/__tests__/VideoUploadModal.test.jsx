import React from "react";
import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {VideoUploadModal} from "../VideoUploadModal";
import {uploadNewVideo} from "../../../../api/calls";

jest.mock("../../../../api/calls", () => ({
    uploadNewVideo: jest.fn(),
}));

describe("VideoUploadModal", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("calls onUploadSuccess and onClose after a successful upload", async () => {
        uploadNewVideo.mockResolvedValueOnce({id: 1});
        const onClose = jest.fn();
        const onUploadSuccess = jest.fn();

        render(
            <VideoUploadModal show={true} onClose={onClose} onUploadSuccess={onUploadSuccess}/>
        );

        const file = new File(["video"], "dance.mp4", {type: "video/mp4"});
        const fileInput = document.querySelector('input[type="file"]');
        fireEvent.change(fileInput, {target: {files: [file]}});

        const form = document.querySelector("#upload-video-form");
        fireEvent.submit(form);

        await waitFor(() => {
            expect(uploadNewVideo).toHaveBeenCalledTimes(1);
            expect(onUploadSuccess).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
        });
    });

    it("does not call onUploadSuccess when upload fails", async () => {
        uploadNewVideo.mockRejectedValueOnce(new Error("Network error"));
        const onClose = jest.fn();
        const onUploadSuccess = jest.fn();

        render(
            <VideoUploadModal show={true} onClose={onClose} onUploadSuccess={onUploadSuccess}/>
        );

        const file = new File(["video"], "dance.mp4", {type: "video/mp4"});
        const fileInput = document.querySelector('input[type="file"]');
        fireEvent.change(fileInput, {target: {files: [file]}});

        const form = document.querySelector("#upload-video-form");
        fireEvent.submit(form);

        await waitFor(() => {
            expect(screen.getByText(/Failed to upload video/i)).toBeInTheDocument();
        });

        expect(onUploadSuccess).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("does not call onUploadSuccess when no file is selected", async () => {
        const onClose = jest.fn();
        const onUploadSuccess = jest.fn();

        render(
            <VideoUploadModal show={true} onClose={onClose} onUploadSuccess={onUploadSuccess}/>
        );

        const form = document.querySelector("#upload-video-form");
        fireEvent.submit(form);

        await waitFor(() => {
            expect(screen.getByText(/Please select a video file to upload/i)).toBeInTheDocument();
        });

        expect(uploadNewVideo).not.toHaveBeenCalled();
        expect(onUploadSuccess).not.toHaveBeenCalled();
    });
});
