import React from "react";
import {render, waitFor} from "@testing-library/react";
import {useOutletContext} from "react-router-dom";
import VideoList from "../VideoList";
import {VIDEO_LIST_CONFIGS} from "../../../config/video_list_config";

jest.mock("react-router-dom", () => ({
    useNavigate: () => jest.fn(),
    useOutletContext: jest.fn(),
}));

jest.mock("../../../hooks/useVideoListParams", () => () => ({
    query: "",
    sort: "newest",
    activeFilters: {},
    serializedParams: "",
    setQuery: jest.fn(),
}));

jest.mock("../../../hooks/useInfiniteScroll", () => () => ({
    loaderRef: {current: null},
    isLoadingMore: false,
}));
jest.mock("../../../hooks/useHashChange", () => ({
    useHashChange: jest.fn(),
}));

jest.mock("../../../config/video_list_config", () => ({
    VIDEO_LIST_CONFIGS: {
        general: {
            fetchFunction: jest.fn(),
            VideoCard: ({video}) => <div data-testid="video-card">{video.title}</div>,
        },
    },
}));

describe("VideoList refreshKey", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        VIDEO_LIST_CONFIGS.general.fetchFunction.mockResolvedValue({
            results: [{id: 1, title: "Test Video"}],
            next: null,
            count: 1,
        });
    });

    it("re-fetches videos when refreshKey increments", async () => {
        useOutletContext.mockReturnValue({refreshKey: 0});

        const {rerender} = render(<VideoList mode="general"/>);

        await waitFor(() => {
            expect(VIDEO_LIST_CONFIGS.general.fetchFunction).toHaveBeenCalledTimes(1);
        });

        useOutletContext.mockReturnValue({refreshKey: 1});
        rerender(<VideoList mode="general"/>);

        await waitFor(() => {
            expect(VIDEO_LIST_CONFIGS.general.fetchFunction).toHaveBeenCalledTimes(2);
        });
    });
});
