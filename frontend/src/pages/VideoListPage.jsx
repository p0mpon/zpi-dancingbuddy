import { Col, Row } from "react-bootstrap";
import FilterSelector from "../components/filters/FilterSelector/FilterSelector";
import { VIDEO_LIST_CONFIGS } from "../config/video_list_config";
import { getFilterGroupsForMode } from "../config/filters";
import SortingSelector from "../components/filters/SortingSelector/SortingSelector";
import VideoList from "../components/PageContent/VideoList";
import VideoSidebar from "../components/PageContent/VideoSidebar/VideoSidebar";

export default function VideoListPage({ mode = "general" }) {
    const config = VIDEO_LIST_CONFIGS[mode] || VIDEO_LIST_CONFIGS.general;
    const filters = getFilterGroupsForMode(config);

    return (
        <>
            <Row className="g-4">
                <Col xs={12} md="auto" className="p-0">
                    <VideoSidebar />
                </Col>

                <Col xs={12} className="video-list-main">
                    <div className="d-flex flex-column gap-3 mb-4">
                        <h2 className="h4 mb-0">{config.title}</h2>

                        <div className="d-flex flex-wrap align-items-center justify-content-start gap-2">
                            {filters.length > 0 && (
                                <FilterSelector filterGroups={filters} />
                            )}

                            <SortingSelector />
                        </div>
                    </div>

                    <VideoList mode={mode} />
                </Col>
            </Row>
        </>
    );
}