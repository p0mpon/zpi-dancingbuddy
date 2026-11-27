import React from "react";
import {act, render} from "@testing-library/react";
import {useHashChange} from "../useHashChange";

function TestHarness({onHashChange}) {
    useHashChange(onHashChange);
    return null;
}

describe("useHashChange", () => {
    afterEach(() => {
        window.location.hash = "";
    });

    test("calls onHashChange immediately with current hash and on hashchange events", () => {
        window.location.hash = "#preview-1";
        const handler = jest.fn();

        const {unmount} = render(<TestHarness onHashChange={handler}/>);
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenLastCalledWith("#preview-1");

        act(() => {
            window.location.hash = "#edit-2";
            window.dispatchEvent(new HashChangeEvent("hashchange"));
        });

        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler).toHaveBeenLastCalledWith("#edit-2");

        unmount();

        act(() => {
            window.location.hash = "#preview-3";
            window.dispatchEvent(new HashChangeEvent("hashchange"));
        });

        expect(handler).toHaveBeenCalledTimes(2);
    });
});
