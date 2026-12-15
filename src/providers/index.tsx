"use client";

import { useEffect } from "react";
import { QueryClientProvider, useIsFetching } from "@tanstack/react-query";
import { Provider } from "react-redux";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { HMSRoomProvider } from "@100mslive/react-sdk";
import Cookies from "js-cookie";
import { store, useAppDispatch } from "@/store";
import { setCredentials } from "@/store/slices/auth.slice";
import GlobalLiveReconnectListener from "@/features/live-stream/components/global-live-reconnect-listener";
import queryClient from "@/lib/query-client";

function AuthRehydrator({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const urlToken = urlParams.get("token");

      if (urlToken && urlToken.trim() !== "") {
        try {
          let parsedUser: any = null;
          try {
            parsedUser = JSON.parse(urlToken);
          } catch {
            parsedUser = JSON.parse(decodeURIComponent(urlToken));
          }

          if (
            parsedUser &&
            (parsedUser._id || parsedUser.id) &&
            parsedUser.role &&
            parsedUser.token
          ) {
            // Save to cookies & localStorage immediately
            Cookies.set("auth-token", parsedUser.token);
            localStorage.setItem("auth-token", parsedUser.token);
            Cookies.set("user", JSON.stringify(parsedUser));
            localStorage.setItem("user", JSON.stringify(parsedUser));
            localStorage.setItem("auth-user", JSON.stringify(parsedUser));

            // Dispatch to Redux store
            dispatch(setCredentials({ user: parsedUser, accessToken: parsedUser.token }));
          }
        } catch (error) {
          console.error("Failed to parse SSO token in AuthRehydrator:", error);
        }

        // Clean the URL query parameter using the History API
        const url = new URL(window.location.href);
        url.searchParams.delete("token");
        window.history.replaceState({}, "", url.pathname + url.search);
      } else {
        // Fallback to normal rehydration
        const token = Cookies.get("auth-token") || localStorage.getItem("auth-token");
        const userStr = localStorage.getItem("user") || localStorage.getItem("auth-user") || Cookies.get("user");
        if (token && userStr) {
          try {
            const user: User = JSON.parse(userStr);
            if (!Cookies.get("auth-token")) {
              Cookies.set("auth-token", token, { path: "/" });
            }
            if (!localStorage.getItem("auth-token")) {
              localStorage.setItem("auth-token", token);
            }
            dispatch(setCredentials({ user, accessToken: token }));
          } catch {
            Cookies.remove("auth-token");
            localStorage.removeItem("auth-token");
            localStorage.removeItem("auth-user");
            localStorage.removeItem("user");
          }
        }
      }
    }
  }, [dispatch]);

  return <>{children}</>;
}

function GlobalQueryLoadingBar() {
  const activeFetches = useIsFetching();
  if (activeFetches <= 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Refreshing data"
      className="fixed top-0 left-0 right-0 z-[100] h-[2.5px] overflow-hidden bg-[#0098EA]/20 pointer-events-none"
    >
      <div className="h-full w-full bg-gradient-to-r from-[#0098EA] via-[#00B4FF] to-[#003DAC] animate-pulse" />
    </div>
  );
}

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <HMSRoomProvider>
          <AuthRehydrator>
            <GlobalQueryLoadingBar />
            <GlobalLiveReconnectListener />
            {children}
            <ToastContainer position="top-right" autoClose={3000} />
          </AuthRehydrator>
        </HMSRoomProvider>
      </QueryClientProvider>
    </Provider>
  );
}
