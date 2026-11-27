import React from "react";
import {act, render, screen} from "@testing-library/react";
import {MemoryRouter, useLocation} from "react-router-dom";
import useVideoListParams from "../useVideoListParams";

jest.mock("../../config/filters", () => ({
    SORTING_OPTIONS: [
        { key: "newest", value: "Newest" },
        { key: "likes", value: "Most Liked" },
        { key: "played", value: "Most Played" },
    ],
}));

function renderHookWithRouter(initialEntry = "/") {
    let hookValue;

    function TestHarness() {
        hookValue = useVideoListParams();
        const location = useLocation();
        return <div data-testid="location-search">{location.search}</div>;
    }

    const utils = render(
        <MemoryRouter initialEntries={[initialEntry]}>
            <TestHarness />
        </MemoryRouter>
    );

    return {
        ...utils,
        getHook: () => hookValue,
        getSearch: () => screen.getByTestId("location-search").textContent,
    };
}

describe("useVideoListParams", () => {
    describe("search query", () => {
        test("reads initial search param from URL and trims on setQuery", () => {
            const { getHook, getSearch } = renderHookWithRouter("/?search=salsa");

            expect(getHook().query).toBe("salsa");

            act(() => {
                getHook().setQuery("  hip hop  ");
            });

            expect(getHook().query).toBe("hip hop");
            expect(getSearch()).toBe("?search=hip+hop");
        });

        test("removes search param when setQuery receives empty or whitespace string", () => {
            const { getHook, getSearch } = renderHookWithRouter("/?search=ballet&sort=likes");

            act(() => {
                getHook().setQuery("   ");
            });

            expect(getHook().query).toBe("");
            expect(getSearch()).toBe("?sort=likes");
        });
    });

    describe("sorting chips state", () => {
        test("defaults to first sorting option when sort param is missing or invalid", () => {
            const { getHook } = renderHookWithRouter("/");
            expect(getHook().sort).toBe("newest");

            const invalid = renderHookWithRouter("/?sort=unknown_sort");
            expect(invalid.getHook().sort).toBe("newest");
        });

        test("switches active sort chip and omits sort param when returning to default", () => {
            const { getHook, getSearch } = renderHookWithRouter("/");

            act(() => {
                getHook().setSort("likes");
            });
            expect(getHook().sort).toBe("likes");
            expect(getSearch()).toBe("?sort=likes");

            act(() => {
                getHook().setSort("played");
            });
            expect(getHook().sort).toBe("played");
            expect(getSearch()).toBe("?sort=played");

            act(() => {
                getHook().setSort("newest");
            });
            expect(getHook().sort).toBe("newest");
            expect(getSearch()).toBe("");
        });
    });

    describe("multi-group filters", () => {
        test("toggles multiple values across distinct filter groups independently", () => {
            const { getHook, getSearch } = renderHookWithRouter("/");

            act(() => {
                getHook().toggleFilter("beginner", "difficulty");
            });
            act(() => {
                getHook().toggleFilter("advanced", "difficulty");
            });
            act(() => {
                getHook().toggleFilter("done", "analysis_status");
            });
            act(() => {
                getHook().toggleFilter("public", "visibility");
            });

            expect(getHook().activeFilters.difficulty).toEqual(["beginner", "advanced"]);
            expect(getHook().activeFilters.analysis_status).toEqual(["done"]);
            expect(getHook().activeFilters.visibility).toEqual(["public"]);

            const params = new URLSearchParams(getSearch());
            expect(params.getAll("difficulty")).toEqual(["beginner", "advanced"]);
            expect(params.getAll("analysis_status")).toEqual(["done"]);
            expect(params.getAll("visibility")).toEqual(["public"]);
        });

        test("removes an active filter value when toggled again and clears targeted groups", () => {
            const { getHook } = renderHookWithRouter(
                "/?difficulty=beginner&difficulty=intermediate&visibility=private"
            );

            act(() => {
                getHook().toggleFilter("beginner", "difficulty");
            });
            expect(getHook().activeFilters.difficulty).toEqual(["intermediate"]);
            expect(getHook().activeFilters.visibility).toEqual(["private"]);

            act(() => {
                getHook().clearFilters(["difficulty", "visibility"]);
            });
            expect(getHook().activeFilters.difficulty).toBeUndefined();
            expect(getHook().activeFilters.visibility).toBeUndefined();
        });

        test("ignores empty or whitespace filter values", () => {
            const { getHook, getSearch } = renderHookWithRouter("/");

            act(() => {
                getHook().toggleFilter("   ", "difficulty");
            });

            expect(getHook().activeFilters.difficulty).toBeUndefined();
            expect(getSearch()).toBe("");
        });
    });
});