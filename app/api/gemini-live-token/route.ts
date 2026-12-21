export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";

// Mints a short-lived, single-use Gemini Live API token for a signed-in user.
// The real GEMINI_API_KEY never leaves the server. Ephemeral tokens only work
// with the Live API, so a leaked token cannot be used for other Gemini calls,
// and it stops working shortly after it is issued.

// A new Live session must start within this window after the token is issued.
const NEW_SESSION_WINDOW_MS = 60 * 1000; // 1 minute
// Messages in a session using this token are rejected after this time.
const SESSION_LIFETIME_MS = 30 * 60 * 1000; // 30 minutes

// Basic per-user rate limit. This lives in memory, so it is per server
// instance (best effort on serverless). It still blunts scripted abuse.
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX = 10; // tokens per user per window
const recentRequests = new Map<string, number[]>();

function isRateLimited(userId: string): boolean {
    const now = Date.now();
    const timestamps = (recentRequests.get(userId) ?? []).filter(
        (t) => now - t < RATE_LIMIT_WINDOW_MS
    );
    if (timestamps.length >= RATE_LIMIT_MAX) {
        recentRequests.set(userId, timestamps);
        return true;
    }
    timestamps.push(now);
    recentRequests.set(userId, timestamps);

    // Keep the map from growing without bound.
    if (recentRequests.size > 5000) {
        recentRequests.forEach((times, id) => {
            if (times.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) {
                recentRequests.delete(id);
            }
        });
    }
    return false;
}

export async function POST() {
    try {
        const cookieStore = await cookies();
        const supabase = createClient(cookieStore);

        // getUser() verifies the session with Supabase instead of trusting the cookie.
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        if (isRateLimited(user.id)) {
            return NextResponse.json(
                { error: "Too many live sessions started. Please wait a few minutes and try again." },
                { status: 429 }
            );
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
            return NextResponse.json({ error: "Live coaching is not configured" }, { status: 500 });
        }

        const ai = new GoogleGenAI({
            apiKey,
            // Ephemeral tokens are only supported on v1alpha in this SDK version.
            httpOptions: { apiVersion: "v1alpha" },
        });

        const now = Date.now();
        const token = await ai.authTokens.create({
            config: {
                uses: 1,
                expireTime: new Date(now + SESSION_LIFETIME_MS).toISOString(),
                newSessionExpireTime: new Date(now + NEW_SESSION_WINDOW_MS).toISOString(),
            },
        });

        if (!token.name) {
            throw new Error("Gemini did not return a token");
        }

        return NextResponse.json(
            { token: token.name },
            { headers: { "Cache-Control": "no-store" } }
        );
    } catch (error) {
        console.error("POST /api/gemini-live-token error:", error);
        return NextResponse.json({ error: "Could not start live coaching" }, { status: 500 });
    }
}
