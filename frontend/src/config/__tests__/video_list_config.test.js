import {VIDEO_LIST_CONFIGS} from '../video_list_config';
import {getFullLibraryVideo, getLibraryVideoDetails, getMyFullVideo, getMyVideoDetails,} from '../../api/calls';

jest.mock('../../api/calls', () => ({
    getAllVideos: jest.fn(),
    getFullLibraryVideo: jest.fn(),
    getLibraryVideoDetails: jest.fn(),
    getLikedVideos: jest.fn(),
    getMyFullVideo: jest.fn(),
    getMyVideoDetails: jest.fn(),
    getMyVideos: jest.fn(),
}));

describe('VIDEO_LIST_CONFIGS', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('defines expected list configurations', () => {
        expect(Object.keys(VIDEO_LIST_CONFIGS)).toEqual([
            'general',
            'liked_videos',
            'played_videos',
            'user_specific',
        ]);
    });

    it('delegates getVideoDetails and getFullVideo for general, liked_videos, and played_videos', () => {
        for (const key of ['general', 'liked_videos', 'played_videos']) {
            VIDEO_LIST_CONFIGS[key].getVideoDetails(42);
            VIDEO_LIST_CONFIGS[key].getFullVideo(42);
        }

        expect(getLibraryVideoDetails).toHaveBeenCalledTimes(3);
        expect(getLibraryVideoDetails).toHaveBeenCalledWith(42);
        expect(getFullLibraryVideo).toHaveBeenCalledTimes(3);
        expect(getFullLibraryVideo).toHaveBeenCalledWith(42);
    });

    it('delegates getVideoDetails and getFullVideo for user_specific', () => {
        VIDEO_LIST_CONFIGS.user_specific.getVideoDetails(99);
        VIDEO_LIST_CONFIGS.user_specific.getFullVideo(99);

        expect(getMyVideoDetails).toHaveBeenCalledWith(99);
        expect(getMyFullVideo).toHaveBeenCalledWith(99);
    });
});
