import {Nav} from "react-bootstrap";
import {NavLink} from "react-router-dom";
import {VIDEO_LIST_CONFIGS} from "../../../config/video_list_config";
import {useAuth} from "../../../context/AuthContext";
import "./VideoSidebar.css";

const SECTIONS = [
    {
        heading: "Video library",
        keys: ["general", "liked_videos"],
    },
    // {
    //     heading: "Personal",
    //     keys: ["user_specific"],
    // },
];

export default function VideoSidebar() {
    const {user} = useAuth();

    return (
        <aside className="video-sidebar" aria-label="Video views">
            {SECTIONS.map((section) => {
                const items = section.keys
                    .filter((key) => VIDEO_LIST_CONFIGS[key] && (key !== "liked_videos" || Boolean(user)))
                    .map((key) => ({ key, ...VIDEO_LIST_CONFIGS[key] }));

                if (items.length === 0) return null;

                return (
                    <div key={section.heading} className="video-sidebar__section">
                        <div className="video-sidebar__heading">{section.heading}</div>

                        <Nav className="flex-column video-sidebar__nav">
                            {items.map((item) => (
                                <Nav.Link
                                    key={item.key}
                                    as={NavLink}
                                    to={item.to}
                                    end={item.to === "/"}
                                    className="video-sidebar__link"
                                >
                                    {item.title}
                                </Nav.Link>
                            ))}
                        </Nav>

                        <div className="video-sidebar__divider" role="separator" />
                    </div>
                );
            })}
        </aside>
    );
}