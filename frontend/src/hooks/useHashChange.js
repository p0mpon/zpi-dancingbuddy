import {useEffect} from "react";

export function useHashChange(onHashChange) {
    useEffect(() => {
        const handleChange = () => {
            onHashChange(window.location.hash);
        };

        handleChange();
        window.addEventListener("hashchange", handleChange);
        return () => window.removeEventListener("hashchange", handleChange);
    }, [onHashChange]);
}