"use client";

import { createContext, FC, ReactNode, useContext } from "react";
import { useLiveAPI, UseLiveAPIResults } from "@/hooks/useLiveAPI";
import { LiveClientOptions } from "@/types/live-api";

const LiveAPIContext = createContext<UseLiveAPIResults | undefined>(undefined);

export type LiveAPIProviderProps = {
    children: ReactNode;
};

// Asks the server for a short-lived, single-use Live API token.
// The real Gemini API key stays on the server.
async function fetchLiveToken(): Promise<string> {
    const res = await fetch("/api/gemini-live-token", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
        throw new Error(data.error || `Could not get a live coaching token (${res.status})`);
    }
    return data.token as string;
}

// Defined once at module level so useLiveAPI's client stays stable across renders.
const liveClientOptions: LiveClientOptions = { getToken: fetchLiveToken };

export const LiveAPIProvider: FC<LiveAPIProviderProps> = ({ children }) => {
    const liveAPI = useLiveAPI(liveClientOptions);

    return (
        <LiveAPIContext.Provider value={liveAPI}>
            {children}
        </LiveAPIContext.Provider>
    );
};

export const useLiveAPIContext = () => {
    const context = useContext(LiveAPIContext);
    return context ?? null;
};
