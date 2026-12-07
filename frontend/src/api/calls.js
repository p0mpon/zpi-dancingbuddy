import {api} from "./axios_instances";
import {API_ENDPOINTS} from "./endpoints";
import {DANCE_ATTEMPT_PAGE_LIMIT, MAIN_PAGE_LIMIT} from "../config/pagination";

const MEDIA_TRANSFER_TIMEOUT_MS = 120000;

//--- auth endpoints ---

export async function getCSRFToken(){
    try {
        await api.get(API_ENDPOINTS.csrf);
    } catch (e) {
        console.error("Failed to fetch CSRF token", e);
        throw e;
    }
}

export async function registerUser(userData) {
    try {
        const response = await api.post(API_ENDPOINTS.register, userData);
        return response.data;
    } catch (e) {
        throw e;
    }
}
export async function loginUser(userData) {
    try {
        const response = await api.post(API_ENDPOINTS.login, userData);
        return response.data;
    } catch (e) {
        throw e;
    }
}

export async function logoutUser() {
    try {
        await api.post(API_ENDPOINTS.logout);
    } catch (e) {
        throw e;
    }
}

export async function resetPassword(userData) {

}

//--- user endpoints ---

export async function getCurrentUser() {
    try {
        const response = await api.get(API_ENDPOINTS.current_user);
        return response.data;
    } catch (e){
        if (e.response?.status === 401) {
            return null;
        }

        console.error("Failed to fetch current user session:", e);
        return null;
    }
}

export async function updateCurrentUserProfile(profileData) {
    try {
        const formData = new FormData();
        if (profileData.nickname !== undefined) formData.append("nickname", profileData.nickname);
        if (profileData.bio !== undefined) formData.append("bio", profileData.bio);
        if (profileData.avatar) formData.append("avatar", profileData.avatar);

        const response = await api.patch(API_ENDPOINTS.current_user, formData);
        return response.data;
    } catch (e) {
        console.error("Failed to update profile:", e.response?.data || e);
        throw e;
    }
}

export async function deleteUserAvatar() {
    try {
        const response = await api.delete(API_ENDPOINTS.delete_avatar);
        return response.data;
    } catch (e) {
        console.error("Failed to delete avatar:", e.response?.data || e);
        throw e;
    }
}

export async function changeUserUsername(payload) {
    try {
        const response = await api.patch(API_ENDPOINTS.change_login, payload);
        return response.data;
    } catch (e) {
        console.error("Failed to change username:", e.response?.data || e);
        throw e;
    }
}

export async function changeUserPassword(payload) {
    try {
        const response = await api.post(API_ENDPOINTS.change_password, payload);
        return response.data;
    } catch (e) {
        console.error("Failed to change password:", e.response?.data || e);
        throw e;
    }
}

export async function regenerateUserRecoveryCode(payload) {
    try {
        const response = await api.post(API_ENDPOINTS.recovery_code, payload);
        return response.data;
    } catch (e) {
        console.error("Failed to regenerate recovery code:", e.response?.data || e);
        throw e;
    }
}

export async function deleteCurrentUserAccount(payload) {
    try {
        const response = await api.delete(API_ENDPOINTS.current_user, { data: payload });
        return response.data;
    } catch (e) {
        console.error("Failed to delete account:", e.response?.data || e);
        throw e;
    }
}

export async function getUser(nickname) {
    try {
        const response = await api.get(API_ENDPOINTS.public_profile(nickname))
        return response.data;
    } catch (e) {
        if (e.response?.status === 404) {
            return null;
        }

        console.error(`Unexpected error fetching user "${nickname}":`, e);
        throw e;
    }
}

//--- my video endpoints ---

export async function getMyVideos({searchQuery, difficulty, analysisStatus, visibility, ordering, nextUrl}) {
    try {
        if (nextUrl) {
            const response = await api.get(nextUrl)
            return response.data;
        }
        const params = {};

        params.limit = MAIN_PAGE_LIMIT;
        if (searchQuery) params.search = searchQuery;
        if (difficulty) params.difficulty = difficulty;
        if (analysisStatus) params.analysis_status = analysisStatus;
        if (visibility) params.visibility = visibility;
        if (ordering) params.ordering = ordering;

        const response = await api.get(API_ENDPOINTS.my_videos, {params});
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function uploadNewVideo(video) {
    try {
        const response = await api.post(API_ENDPOINTS.my_videos, video, {
            timeout: MEDIA_TRANSFER_TIMEOUT_MS,
        });
        return response.data;
    } catch (e) {
        console.error("error details:", e.response?.data);
        throw e;
    }
}

export async function getMyVideoDetails(id) {
    try {
        const response = await api.get(API_ENDPOINTS.my_video_details(id))
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export const getVideoStreamUrl = (videoId) =>
    `${api.defaults.baseURL}${API_ENDPOINTS.video_stream(videoId)}`;

export const getVideoStream = async (videoId) => {
    const response = await api.get(API_ENDPOINTS.video_stream(videoId), {
        responseType: 'blob',
        timeout: MEDIA_TRANSFER_TIMEOUT_MS,
    });
    return URL.createObjectURL(response.data);
};

export async function getMyFullVideo(id) {
    try {
        const response = await api.get(API_ENDPOINTS.my_video_details(id))
        const stream_response = await api.get(API_ENDPOINTS.video_stream(id), {
            responseType: 'blob',
            timeout: MEDIA_TRANSFER_TIMEOUT_MS,
        });

        const blob = URL.createObjectURL(stream_response.data);

        return {
            ...response.data,
            file: blob
        };
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function editVideo(id, videoData) {
    try {
        const response = await api.patch(API_ENDPOINTS.my_video_details(id), videoData)
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function publishVideo(id) {
    try {
        const response = await api.patch(API_ENDPOINTS.my_video_details(id), {
            visibility: 'public'
        });
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function privateVideo(id) {
    try {
        const response = await api.patch(API_ENDPOINTS.my_video_details(id), {
            visibility: 'private'
        });
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function deleteVideo(id) {
    try {
        const response = await api.delete(API_ENDPOINTS.my_video_details(id))
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function getVideoAnalysis(id) {
    try {
        const response = await api.get(API_ENDPOINTS.video_analysis(id));
        return response.data;
    } catch (e) {
        console.error("Failed to fetch reference analysis:", e);
        throw e;
    }
}

export async function rerunAnalysis(video_id) {

}

//--- library endpoints ---

export async function getAllVideos({searchQuery, difficulty, ordering, nextUrl}) {
    try {
        if (nextUrl) {
            const response = await api.get(nextUrl)
            return response.data;
        }
        const params = {};

        params.limit = MAIN_PAGE_LIMIT;
        if (searchQuery) params.search = searchQuery;
        if (difficulty) params.difficulty = difficulty;
        if (ordering) params.ordering = ordering;

        const response = await api.get(API_ENDPOINTS.videos, {params});
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function getLikedVideos({searchQuery, difficulty, ordering, nextUrl}) {
    try {
        if (nextUrl) {
            const response = await api.get(nextUrl)
            return response.data;
        }
        const params = {};

        params.limit = MAIN_PAGE_LIMIT;
        if (searchQuery) params.search = searchQuery;
        if (difficulty) params.difficulty = difficulty;
        if (ordering) params.ordering = ordering;

        const response = await api.get(API_ENDPOINTS.liked_videos, {params});
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function getLibraryVideoDetails(id) {
    try {
        const response = await api.get(API_ENDPOINTS.video_details(id))
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function getFullLibraryVideo(id){
    try {
        const response = await api.get(API_ENDPOINTS.video_details(id))
        const stream_response = await api.get(API_ENDPOINTS.video_stream(id), {
            responseType: 'blob',
            timeout: MEDIA_TRANSFER_TIMEOUT_MS,
        });

        const blob = URL.createObjectURL(stream_response.data);

        return {
            ...response.data,
            file: blob
        };
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function LikeVideo(id) {
    try {
        const response = await api.put(API_ENDPOINTS.like_video(id))
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function UnlikeVideo(id) {
    try {
        const response = await api.delete(API_ENDPOINTS.like_video(id))
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

//--- dance attempt endpoints ---

export async function getDanceAttemptsForVideo(videoId, nextUrl) {
    if(!videoId && !nextUrl) {
        console.error("You must provide a videoId for video");
        throw "You must provide a videoId for video";
    }
    try {
        if (nextUrl) {
            const response = await api.get(nextUrl)
            return response.data;
        }
        const params = {};

        params.limit = DANCE_ATTEMPT_PAGE_LIMIT;
        params.video_id = videoId;
        const response = await api.get(API_ENDPOINTS.video_dance_attempts, {params})
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}

export async function getAllDanceAttemptsForVideo(videoId) {
    const allAttempts = [];
    let nextUrl = null;
    let isFirstPage = true;

    while (isFirstPage || nextUrl) {
        const data = await getDanceAttemptsForVideo(videoId, nextUrl);
        allAttempts.push(...(data.results || []));
        nextUrl = data.next;
        isFirstPage = false;
    }

    const seen = new Set();
    return allAttempts.filter((attempt) => {
        if (seen.has(attempt.id)) return false;
        seen.add(attempt.id);
        return true;
    });
}

export async function postDanceAttempt(referenceVideoId, frames, videoBlob, isMirrored = false) {
    try {
        const formData = new FormData();
        formData.append('reference_video_id', referenceVideoId);
        formData.append('recording', videoBlob, 'practice_attempt.webm');
        formData.append('mediapipe_data', JSON.stringify(frames));
        formData.append('is_mirrored', isMirrored ? 'true' : 'false');

        const response = await api.post(API_ENDPOINTS.dance_attempts, formData, {
            timeout: MEDIA_TRANSFER_TIMEOUT_MS,
            headers: {
                'Content-Type': 'multipart/form-data'
            }
        });
        return response.data;
    } catch (e) {
        console.error("error details:", e.response?.data);
        throw e;
    }
}

export async function getDanceAttemptStatus(attemptId) {
    try {
        const response = await api.get(API_ENDPOINTS.dance_attempt_status(attemptId));
        return response.data;
    } catch (e) {
        console.error("Failed to fetch score status:", e);
        throw e;
    }
}

export async function reanalyzeDanceAttempt(attemptId) {
    try {
        const response = await api.post(API_ENDPOINTS.attempt_reanalysis(attemptId));
        return response.data;
    } catch (e) {
        console.error("Failed to reanalyze dance attempt:", e.response?.data ?? e);
        throw e;
    }
}

export const getDanceAttemptStreamUrl = (attemptId) =>
    `${api.defaults.baseURL}${API_ENDPOINTS.dance_attempt_stream(attemptId)}`;

export const getDanceAttemptStream = async (attemptId) => {
    const response = await api.get(API_ENDPOINTS.dance_attempt_stream(attemptId), {
        responseType: 'blob',
        timeout: MEDIA_TRANSFER_TIMEOUT_MS,
    });
    return URL.createObjectURL(response.data);
};

export async function getPastDanceAttempt(attemptId){
    try {
        const response = await api.get(API_ENDPOINTS.retrieve_dance_attempt(attemptId))
        return response.data;
    } catch (e) {
        console.error(e);
        throw e;
    }
}
