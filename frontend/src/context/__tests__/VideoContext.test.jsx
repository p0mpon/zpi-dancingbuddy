import React from "react";
import {act, render, screen, waitFor} from "@testing-library/react";
import {useVideo, VideoProvider} from "../VideoContext";
import {getDanceAttemptsForVideo} from "../../api/calls";
import {useAuth} from "../AuthContext";
import {VIDEO_LIST_CONFIGS} from "../../config/video_list_config";

jest.mock("../AuthContext", () => ({
    useAuth: jest.fn(() => ({
        user: {username: "testuser"},
    })),
}));

jest.mock("../../api/calls", () => ({
    getDanceAttemptsForVideo: jest.fn(),
    getAllDanceAttemptsForVideo: jest.fn(),
    reanalyzeDanceAttempt: jest.fn(),
}));

jest.mock("../../config/video_list_config", () => ({
    VIDEO_LIST_CONFIGS: {
        general: {
            getVideoDetails: jest.fn(),
            getFullVideo: jest.fn(),
        },
        user_specific: {
            getVideoDetails: jest.fn(),
            getFullVideo: jest.fn(),
        },
    },
}));

function VideoHarness({onReady}) {
    const ctx = useVideo();
    React.useEffect(() => {
        onReady(ctx);
    }, [ctx, onReady]);
    return <div>{ctx.currentVideo ? ctx.currentVideo.title : "no-video"}</div>;
}

describe("VideoContext", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        useAuth.mockReturnValue({user: {username: "testuser"}});
        VIDEO_LIST_CONFIGS.general.getFullVideo.mockResolvedValue({id: 1, title: "Demo Dance"});
        getDanceAttemptsForVideo.mockResolvedValue({results: [{id: 10, status: "done"}], next: null});
    });

    test("fetches full video and dance attempts on mount", async () => {
        let latestCtx;
        render(
            <VideoProvider mode="general" videoId={1}>
                <VideoHarness onReady={(c) => (latestCtx = c)}/>
            </VideoProvider>
        );

        await waitFor(() => expect(screen.getByText("Demo Dance")).toBeInTheDocument());
        expect(VIDEO_LIST_CONFIGS.general.getFullVideo).toHaveBeenCalledWith(1);
        expect(getDanceAttemptsForVideo).toHaveBeenCalledWith(1);
        expect(latestCtx.attempts).toEqual([{id: 10, status: "done"}]);
    });

    test("refreshVideo updates currentVideo and calls onVideoUpdated", async () => {
        const onVideoUpdated = jest.fn();
        let latestCtx;

        render(
            <VideoProvider mode="general" videoId={1} onVideoUpdated={onVideoUpdated}>
                <VideoHarness onReady={(c) => (latestCtx = c)}/>
            </VideoProvider>
        );

        await waitFor(() => expect(screen.getByText("Demo Dance")).toBeInTheDocument());

        VIDEO_LIST_CONFIGS.general.getFullVideo.mockResolvedValueOnce({id: 1, title: "Updated Dance"});
        await act(async () => {
            await latestCtx.refreshVideo(1);
        });

        expect(screen.getByText("Updated Dance")).toBeInTheDocument();
        expect(onVideoUpdated).toHaveBeenCalledWith({id: 1, title: "Updated Dance"});
    });
});
