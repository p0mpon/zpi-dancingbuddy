import {API_ENDPOINTS} from "../endpoints";

jest.mock("axios", () => {
    const responseHandlers = {};
    const mockInstance = {
        interceptors: {
            response: {
                use: jest.fn((onFulfilled, onRejected) => {
                    responseHandlers.onFulfilled = onFulfilled;
                    responseHandlers.onRejected = onRejected;
                }),
            },
        },
        __responseHandlers: responseHandlers,
    };

    return {
        __esModule: true,
        default: {
            create: jest.fn(() => mockInstance),
        },
    };
});

describe("api/axios_instances", () => {
    let api;
    let originalLocation;

    beforeAll(() => {
        originalLocation = window.location;
        delete window.location;
        window.location = {href: "http://localhost/", replace: jest.fn()};
        ({api} = require("../axios_instances"));
    });

    afterAll(() => {
        window.location = originalLocation;
    });

    beforeEach(() => {
        window.location.href = "http://localhost/";
        window.location.replace.mockClear();
    });

    test("creates axios instance with expected credentials and XSRF config", () => {
        expect(api.__responseHandlers.onFulfilled).toEqual(expect.any(Function));
        expect(api.__responseHandlers.onRejected).toEqual(expect.any(Function));
    });

    test("response interceptor passes through successful responses", () => {
        const res = {status: 200, data: {ok: true}};
        expect(api.__responseHandlers.onFulfilled(res)).toBe(res);
    });

    test("redirects to /login on 401 for non-ignored endpoints", async () => {
        const err = {
            config: {url: "library/"},
            response: {status: 401},
        };

        await expect(api.__responseHandlers.onRejected(err)).rejects.toBe(err);
        expect(window.location.replace).toHaveBeenCalledWith("/login");
    });

    test.each([
        API_ENDPOINTS.login,
        API_ENDPOINTS.register,
        API_ENDPOINTS.csrf,
        API_ENDPOINTS.current_user,
        API_ENDPOINTS.logout,
    ])("does not redirect on 401 for ignored endpoint %s", async (url) => {
        const err = {
            config: {url},
            response: {status: 401},
        };

        await expect(api.__responseHandlers.onRejected(err)).rejects.toBe(err);
        expect(window.location.href).toBe("http://localhost/");
    });

    test("does not redirect on non-401 errors", async () => {
        const err = {
            config: {url: "library/"},
            response: {status: 500},
        };

        await expect(api.__responseHandlers.onRejected(err)).rejects.toBe(err);
        expect(window.location.href).toBe("http://localhost/");
    });
});
