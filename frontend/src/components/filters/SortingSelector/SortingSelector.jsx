import {SORTING_OPTIONS} from "../../../config/filters";
import useVideoQueryParams from "../../../hooks/useVideoListParams";
import './SortingSelector.css'

export default function SortingSelector({}){
    const { sort, setSort } = useVideoQueryParams();
    
    return (
        <div
            role="radiogroup"
            aria-label="Sort videos"
            className="d-flex flex-wrap align-items-center gap-2"
        >
            {SORTING_OPTIONS.map((opt) => {
                const isSelected = sort === opt.key;
                return (
                    <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setSort(opt.key)}
                        className={`sort-pill ${
                            isSelected
                                ? "sort-pill--active"
                                : "sort-pill--inactive"
                        }`}
                    >
                        {opt.value}
                    </button>
                );
            })}
        </div>
    )
}