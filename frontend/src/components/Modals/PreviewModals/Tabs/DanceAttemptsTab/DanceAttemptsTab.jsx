import React from "react";
import {Alert, Button, Spinner} from "react-bootstrap";
import {ArrowClockwise, ChevronRight} from "react-bootstrap-icons";
import {useNavigate} from "react-router-dom";
import useInfiniteScroll from "../../../../../hooks/useInfiniteScroll";
import {formatDate} from "../../../../../utils/date_time_format";
import {useVideo} from "../../../../../context/VideoContext";
import "./DanceAttemptsTab.css";

function ScoreDelta({label, value}) {
    if (value === null || value === undefined) {
        return null;
    }

    const isPositive = value >= 0;
    const colorClass = isPositive ? "text-success" : "text-danger";
    const symbol = isPositive ? "▴" : "▾";

    return (
        <span className={`d-inline-flex align-items-center gap-1 small fw-semibold ${colorClass}`}>
            <span>{symbol}</span>
            <span>{Math.abs(value)}</span>
            {label && <span className="text-secondary fw-normal">{label}</span>}
        </span>
    );
}

export default function DanceAttemptsTab() {
    const navigate = useNavigate();
    const {
        attempts,
        loadingAttempts,
        hasMoreAttempts,
        fetchNextAttemptsPage,
        reanalyzingAll,
        reanalyzeProgress,
        reanalyzeError,
        reanalyzeAllAttempts,
    } = useVideo();

    const {loaderRef, isLoadingMore} = useInfiniteScroll(fetchNextAttemptsPage, hasMoreAttempts);

    const lastAttempt = attempts.length > 0 ? attempts[0] : null;
    const previousAttempts = attempts.length > 1 ? attempts.slice(1) : [];

    const handleOpenAttempt = (attempt) => {
        if (!attempt?.id || attempt.status !== "done") {
            return;
        }
        navigate(`/score/${attempt.id}`);
    };

    const handleRowKeyDown = (event, attempt) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleOpenAttempt(attempt);
        }
    };

    return (
        <div className="overflow-y-auto pe-2 text-light" style={{maxHeight: "460px"}}>
            {loadingAttempts && attempts.length === 0 ? (
                <div className="text-center py-4">
                    <Spinner animation="border" variant="light" size="sm"/>
                </div>
            ) : attempts.length === 0 ? (
                <div className="py-3">
                    <p className="text-light fs-6 mb-1">No attempts yet</p>
                    <p className="text-secondary mb-0">Play the video, you coward.</p>
                </div>
            ) : (
                <div className="d-flex flex-column gap-3">
                    <div className="d-flex flex-column gap-2">
                        <div className="d-flex justify-content-between align-items-center">
                            <span className="text-secondary small">Attempts</span>
                            <Button
                                size="sm"
                                className="d-flex align-items-center gap-2 rounded-2 px-2 py-1 attempt-action-btn"
                                onClick={reanalyzeAllAttempts}
                                disabled={reanalyzingAll}
                            >
                                {reanalyzingAll ? (
                                    <>
                                        <Spinner animation="border" size="sm"/>
                                        <span>
                                            {reanalyzeProgress.total > 0
                                                ? `Reanalyzing (${reanalyzeProgress.completed}/${reanalyzeProgress.total})...`
                                                : "Reanalyzing..."}
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <ArrowClockwise size={13}/>
                                        <span>Reanalyze all</span>
                                    </>
                                )}
                            </Button>
                        </div>

                        {reanalyzeError && (
                            <Alert variant="danger" className="py-2 px-3 mb-0 small">
                                {reanalyzeError}
                            </Alert>
                        )}
                    </div>

                    {lastAttempt && (
                        <div className="pb-3 attempt-divider">
                            <div className="d-flex align-items-center gap-2 mb-2">
                                <span className="fw-semibold text-light">Last attempt</span>
                                <span className="text-secondary">•</span>
                                <span className="text-light opacity-75">{formatDate(lastAttempt.created_at)}</span>
                            </div>

                            {lastAttempt.status === "done" ? (
                                <>
                                    <div
                                        className="d-flex align-items-baseline justify-content-between flex-wrap gap-2 mb-3">
                                        <div className="attempt-score-highlight">
                                            <span className="fw-bold fs-4 me-1">{lastAttempt.score}</span>
                                            <span className="fs-6">score</span>
                                        </div>

                                        <div className="d-flex align-items-center gap-3">
                                            <ScoreDelta label="prev" value={lastAttempt.score_diff_previous}/>
                                            <ScoreDelta label="best" value={lastAttempt.score_diff_best}/>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => handleOpenAttempt(lastAttempt)}
                                        className="btn btn-sm d-inline-flex align-items-center gap-2 px-3 py-2 rounded-2 fw-medium attempt-analysis-btn"
                                    >
                                        <span>See full analysis</span>
                                        <ChevronRight size={14}/>
                                    </button>
                                </>
                            ) : (
                                <span
                                    className={`${
                                        lastAttempt.status === "failed" ? "text-danger" : "text-warning"
                                    } text-uppercase small fw-bold`}
                                >
                                    {lastAttempt.status}
                                </span>
                            )}
                        </div>
                    )}

                    {previousAttempts.length > 0 && (
                        <div className="d-flex flex-column gap-2">
                            {previousAttempts.map((attempt) => {
                                const isClickable = attempt.status === "done";

                                return (
                                    <div
                                        key={attempt.id}
                                        role={isClickable ? "button" : undefined}
                                        tabIndex={isClickable ? 0 : undefined}
                                        onClick={isClickable ? () => handleOpenAttempt(attempt) : undefined}
                                        onKeyDown={isClickable ? (e) => handleRowKeyDown(e, attempt) : undefined}
                                        className={`d-flex justify-content-between align-items-center py-1 px-2 rounded-2 gap-3 ${
                                            isClickable ? "attempt-row-clickable" : ""
                                        }`}
                                    >
                                        <div className="d-flex align-items-center gap-2 text-nowrap">
                                            <span className="text-light opacity-75">
                                                {formatDate(attempt.created_at)}
                                            </span>
                                            {attempt.status === "done" && (
                                                <>
                                                    <span className="text-secondary">•</span>
                                                    <span className="fw-bold text-light">{attempt.score}</span>
                                                </>
                                            )}
                                        </div>

                                        {attempt.status === "done" ? (
                                            <div className="d-flex align-items-center gap-3 flex-shrink-0">
                                                <ScoreDelta label="prev" value={attempt.score_diff_previous}/>
                                                <ScoreDelta label="best" value={attempt.score_diff_best}/>
                                            </div>
                                        ) : (
                                            <span
                                                className={`${
                                                    attempt.status === "failed" ? "text-danger" : "text-warning"
                                                } small text-uppercase`}
                                            >
                                                {attempt.status}
                                            </span>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div ref={loaderRef} className="text-center py-2">
                        {isLoadingMore && (
                            <div className="d-flex justify-content-center align-items-center gap-2 text-muted">
                                <Spinner animation="border" size="sm" variant="secondary"/>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}