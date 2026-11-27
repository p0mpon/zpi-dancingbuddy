import {
    changeUserPassword,
    changeUserUsername,
    deleteCurrentUserAccount,
    deleteUserAvatar,
    deleteVideo,
    editVideo,
    getAllVideos,
    getCSRFToken,
    getCurrentUser,
    getDanceAttemptsForVideo,
    getLikedVideos,
    getMyVideos,
    LikeVideo,
    loginUser,
    logoutUser,
    postDanceAttempt,
    privateVideo,
    publishVideo,
    reanalyzeDanceAttempt,
    regenerateUserRecoveryCode,
    registerUser,
    UnlikeVideo,
    updateCurrentUserProfile,
} from "../calls";
import {api} from "../axios_instances";
import {API_ENDPOINTS} from "../endpoints";

jest.mock("../axios_instances", () => ({
    api: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
        patch: jest.fn(),
        delete: jest.fn(),
    },
}));

describe("api/calls", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test("getCSRFToken fetches CSRF endpoint", async () => {
        api.get.mockResolvedValue({data: {}});
        await getCSRFToken();
        expect(api.get).toHaveBeenCalledWith(API_ENDPOINTS.csrf);
    });

    test("loginUser posts credentials and returns response data", async () => {
        api.post.mockResolvedValue({data: {user: {id: 1}}});

        const result = await loginUser({username: "alice", password: "secret"});
        expect(api.post).toHaveBeenCalledWith(API_ENDPOINTS.login, {
            username: "alice",
            password: "secret",
        });
        expect(result).toEqual({user: {id: 1}});
    });

    test("registerUser posts user payload", async () => {
        api.post.mockResolvedValue({data: {id: 2}});

        const payload = {username: "bob", nickname: "Bobby", password: "pass123"};
        const result = await registerUser(payload);
        expect(api.post).toHaveBeenCalledWith(API_ENDPOINTS.register, payload);
        expect(result).toEqual({id: 2});
    });

    test("logoutUser posts to logout endpoint", async () => {
        api.post.mockResolvedValue({});

        await logoutUser();
        expect(api.post).toHaveBeenCalledWith(API_ENDPOINTS.logout);
    });

    test("getCurrentUser returns user data on success and null on 401/403", async () => {
        api.get.mockResolvedValueOnce({data: {username: "alice"}});
        await expect(getCurrentUser()).resolves.toEqual({username: "alice"});

        api.get.mockRejectedValueOnce({response: {status: 401}});
        await expect(getCurrentUser()).resolves.toBeNull();
    });

    test("user profile and account management endpoints", async () => {
        api.patch.mockResolvedValue({data: {ok: true}});
        api.post.mockResolvedValue({data: {code: "NEW-CODE"}});
        api.delete.mockResolvedValue({data: {}});

        await updateCurrentUserProfile({nickname: "NewNick"});
        expect(api.patch).toHaveBeenCalledWith(API_ENDPOINTS.current_user, expect.any(FormData));

        await deleteUserAvatar();
        expect(api.delete).toHaveBeenCalledWith(expect.stringContaining("avatar"));

        await changeUserUsername({new_username: "alice2"});
        expect(api.patch).toHaveBeenCalledWith(expect.any(String), {new_username: "alice2"});

        await changeUserPassword({old_password: "a", new_password: "b"});
        expect(api.post).toHaveBeenCalledWith(expect.any(String), {old_password: "a", new_password: "b"});

        const regen = await regenerateUserRecoveryCode({password: "b"});
        expect(regen).toEqual({code: "NEW-CODE"});

        await deleteCurrentUserAccount({password: "b"});
        expect(api.post).toHaveBeenCalledWith(expect.any(String), {password: "b"});
    });

    test("getAllVideos, getLikedVideos, getMyVideos fetch from their endpoints and respect nextUrl", async () => {
        api.get.mockResolvedValue({data: {results: []}});

        await getAllVideos({searchQuery: "dance"});
        expect(api.get).toHaveBeenCalledWith(
            "library/",
            expect.objectContaining({params: expect.objectContaining({search: "dance"})})
        );

        await getAllVideos({nextUrl: "https://api.example.com/library/?page=2"});
        expect(api.get).toHaveBeenCalledWith("https://api.example.com/library/?page=2");

        await getLikedVideos({});
        expect(api.get).toHaveBeenCalledWith(API_ENDPOINTS.liked_videos, expect.any(Object));

        await getMyVideos({});
        expect(api.get).toHaveBeenCalledWith(API_ENDPOINTS.my_videos, expect.any(Object));
    });

    test("editVideo, publishVideo, privateVideo, deleteVideo call expected methods", async () => {
        api.patch.mockResolvedValue({data: {id: 10, title: "Updated"}});
        api.post.mockResolvedValue({data: {visibility: "public"}});
        api.delete.mockResolvedValue({data: {}});

        const updated = await editVideo(10, {title: "Updated"});
        expect(api.patch).toHaveBeenCalledWith(expect.stringContaining("10"), {title: "Updated"});
        expect(updated).toEqual({id: 10, title: "Updated"});

        await publishVideo(10);
        expect(api.patch).toHaveBeenCalledWith(expect.stringContaining("10"), {visibility: "public"});

        await privateVideo(10);
        expect(api.patch).toHaveBeenCalledWith(expect.stringContaining("10"), {visibility: "private"});

        await deleteVideo(10);
        expect(api.delete).toHaveBeenCalledWith(expect.stringContaining("10"));
    });

    test("LikeVideo and UnlikeVideo call expected endpoints", async () => {
        api.put.mockResolvedValue({data: {liked: true}});
        api.delete.mockResolvedValue({data: {liked: false}});

        await LikeVideo(5);
        expect(api.put).toHaveBeenCalledWith(expect.stringContaining("5"));

        await UnlikeVideo(5);
        expect(api.delete).toHaveBeenCalledWith(expect.stringContaining("5"));
    });

    test("dance attempt endpoints handle nextUrl, post, and reanalyze", async () => {
        api.get.mockResolvedValue({data: {results: []}});
        api.post.mockResolvedValue({data: {id: 99}});

        await getDanceAttemptsForVideo(7);
        expect(api.get).toHaveBeenCalledWith(
            "dance-attempts/",
            expect.objectContaining({params: expect.objectContaining({video_id: 7})})
        );

        await getDanceAttemptsForVideo(7, "https://api.example.com/attempts/?page=2");
        expect(api.get).toHaveBeenCalledWith("https://api.example.com/attempts/?page=2");

        const attempt = await postDanceAttempt(7, [{x: 1}], new Blob(["vid"]));
        expect(api.post).toHaveBeenCalled();
        expect(attempt).toEqual({id: 99});

        await reanalyzeDanceAttempt(99);
        expect(api.post).toHaveBeenCalledWith(expect.stringContaining("99"));
    });
});
