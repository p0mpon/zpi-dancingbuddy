import React, { useEffect, useRef } from "react";
import { render, screen, act, waitFor } from "@testing-library/react";
import useInfiniteScroll from "../useInfiniteScroll";

let observerCallback = null;
let observerOptions = null;
const observeMock = jest.fn();
const disconnectMock = jest.fn();

beforeEach(() => {
    observerCallback = null;
    observerOptions = null;
    observeMock.mockClear();
    disconnectMock.mockClear();

    global.IntersectionObserver = jest.fn((callback, options) => {
        observerCallback = callback;
        observerOptions = options;
        return {
            observe: observeMock,
            disconnect: disconnectMock,
            unobserve: jest.fn(),
        };
    });
});

function InfiniteScrollHarness({ loadMoreAction, hasMore }) {
    const { loaderRef, isLoadingMore } = useInfiniteScroll(loadMoreAction, hasMore);
    const sentinelRef = useRef(null);

    useEffect(() => {
        loaderRef(sentinelRef.current);
    }, [loaderRef]);

    return (
        <div>
            <div ref={sentinelRef} data-testid="sentinel" />
            <div data-testid="loading-state">{String(isLoadingMore)}</div>
        </div>
    );
}

describe("useInfiniteScroll", () => {
    test("creates IntersectionObserver with expected options and observes sentinel node", () => {
        const loadMoreAction = jest.fn(() => Promise.resolve());

        render(<InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={true} />);

        expect(global.IntersectionObserver).toHaveBeenCalledTimes(1);
        expect(observerOptions).toEqual({
            threshold: 0.1,
            rootMargin: "200px",
        });
        expect(observeMock).toHaveBeenCalledWith(screen.getByTestId("sentinel"));
    });

    test("calls loadMoreAction and toggles isLoadingMore while promise is pending", async () => {
        let resolveLoadMore;
        const loadMoreAction = jest.fn(
            () =>
                new Promise((resolve) => {
                    resolveLoadMore = resolve;
                })
        );

        render(<InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={true} />);

        expect(screen.getByTestId("loading-state")).toHaveTextContent("false");

        await act(async () => {
            observerCallback([{ isIntersecting: true }]);
        });

        expect(loadMoreAction).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("loading-state")).toHaveTextContent("true");

        await act(async () => {
            resolveLoadMore();
        });

        await waitFor(() => {
            expect(screen.getByTestId("loading-state")).toHaveTextContent("false");
        });
    });

    test("does not call loadMoreAction when not intersecting or when hasMore is false", async () => {
        const loadMoreAction = jest.fn(() => Promise.resolve());

        const { rerender } = render(
            <InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={true} />
        );

        await act(async () => {
            observerCallback([{ isIntersecting: false }]);
        });
        expect(loadMoreAction).not.toHaveBeenCalled();

        rerender(<InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={false} />);

        await act(async () => {
            observerCallback([{ isIntersecting: true }]);
        });
        expect(loadMoreAction).not.toHaveBeenCalled();
    });

    test("resets isLoadingMore even if loadMoreAction rejects", async () => {
        const loadMoreAction = jest.fn(() => Promise.reject(new Error("Network error")));

        render(<InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={true} />);

        await act(async () => {
            observerCallback([{ isIntersecting: true }]);
        });

        await waitFor(() => {
            expect(screen.getByTestId("loading-state")).toHaveTextContent("false");
        });
    });

    test("disconnects previous observer when loaderRef re-runs", () => {
        const loadMoreAction = jest.fn(() => Promise.resolve());

        const { rerender } = render(
            <InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={true} />
        );

        expect(disconnectMock).toHaveBeenCalledTimes(0);

        rerender(<InfiniteScrollHarness loadMoreAction={loadMoreAction} hasMore={false} />);

        expect(disconnectMock).toHaveBeenCalledTimes(1);
    });
});