import {
    getAllVideos,
    getFullLibraryVideo,
    getLibraryVideoDetails,
    getLikedVideos,
    getMyFullVideo,
    getMyVideoDetails,
    getMyVideos,
} from "../api/calls";
import ClassicVideoCard from "../components/PageContent/VideoCards/ClassicVideoCard/ClassicVideoCard";
import EditorVideoCard from "../components/PageContent/VideoCards/EditorVideoCard/EditorVideoCard";
import DetailsTab from "../components/Modals/PreviewModals/Tabs/DetailsTab/DetailsTab";
import DanceAttemptsTab from "../components/Modals/PreviewModals/Tabs/DanceAttemptsTab/DanceAttemptsTab";

const GENERAL_PREVIEW_TABS = [
    {eventKey: "details", title: "Details", Component: DetailsTab},
    {eventKey: "attempts", title: "Dance Attempts", Component: DanceAttemptsTab},
];

export const VIDEO_LIST_CONFIGS = {
    general: {
        title: "All Videos",
        fetchFunction: getAllVideos,
        getVideoDetails: (id) => getLibraryVideoDetails(id),
        getFullVideo: (id) => getFullLibraryVideo(id),
        VideoCard: ClassicVideoCard,
        filters: ['difficulty'],
        previewTabs: GENERAL_PREVIEW_TABS,
        to: "/"
    },
    liked_videos: {
        title: "Liked Videos",
        fetchFunction: getLikedVideos,
        getVideoDetails: (id) => getLibraryVideoDetails(id),
        getFullVideo: (id) => getFullLibraryVideo(id),
        VideoCard: ClassicVideoCard,
        filters: ['difficulty'],
        previewTabs: GENERAL_PREVIEW_TABS,
        to: "/liked"
    },
    played_videos: {
        title: "Previously Played Videos",
        fetchFunction: getLikedVideos,
        getVideoDetails: (id) => getLibraryVideoDetails(id),
        getFullVideo: (id) => getFullLibraryVideo(id),
        VideoCard: ClassicVideoCard,
        filters: ['difficulty'],
        previewTabs: GENERAL_PREVIEW_TABS,
        to: "/played"
    },
    user_specific: {
        title: "Your Videos",
        fetchFunction: getMyVideos,
        getVideoDetails: (id) => getMyVideoDetails(id),
        getFullVideo: (id) => getMyFullVideo(id),
        VideoCard: EditorVideoCard,
        filters: ['difficulty', 'analysis_status', 'visibility'],
        previewTabs: [
            {eventKey: "details", title: "Details", Component: DetailsTab},
            {eventKey: "attempts", title: "Dance Attempts", Component: DanceAttemptsTab},
        ],
        to: "/my-videos"
    }
};
