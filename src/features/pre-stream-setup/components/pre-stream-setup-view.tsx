"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { IoChevronBack } from "react-icons/io5";
import { toast } from "react-toastify";
import VideoPreviewCard from "./video-preview-card";
import StreamStatusCard from "./stream-status-card";
import { liveSocketService } from "@/features/live-stream/services/live-socket.service";
import {
  checkAndRequestCameraPermission,
  resolveCameraErrorMessage,
} from "@/features/live-stream/utils/camera-permission";
import { isValidLiveProduct } from "@/features/home/api/lives.service";
import queryClient from "@/lib/query-client";

export default function PreStreamSetupView() {
  const router = useRouter();

  const [draftData, setDraftData] = useState<{
    title: string;
    description: string;
    category: string;
    products: string[];
    thumbnail: string;
  }>({
    title: "",
    description: "",
    category: "",
    products: [],
    thumbnail: "",
  });

  // Pre-connect live socket and load draft stream info on page load
  useEffect(() => {
    liveSocketService.connect();

    if (typeof window !== "undefined") {
      try {
        const stored =
          sessionStorage.getItem("draft_live_stream") ||
          localStorage.getItem("draft_live_stream");
        if (stored) {
          const parsed = JSON.parse(stored);
          setDraftData((prev) => ({
            ...prev,
            ...parsed,
            thumbnail: parsed.posterImage || parsed.thumbnail || prev.thumbnail,
          }));
        }
      } catch (err) {
        console.warn("Could not read draft_live_stream from storage:", err);
      }
    }
  }, []);

  const [isMicOn, setIsMicOn] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isStarting, setIsStarting] = useState(false);
  const isTogglingCameraRef = useRef(false);
  const manualCameraAttemptRef = useRef(false);

  const handleToggleMic = () => {
    const nextState = !isMicOn;
    setIsMicOn(nextState);
    toast.info(nextState ? "Microphone Unmuted" : "Microphone Muted", {
      autoClose: 1500,
      toastId: "mic-status-toast",
    });
  };

  const handleToggleCamera = async () => {
    if (isTogglingCameraRef.current) return;

    if (isCameraOn) {
      manualCameraAttemptRef.current = false;
      setIsCameraOn(false);
      toast.info("Camera Disabled", {
        autoClose: 1500,
        toastId: "camera-status-toast",
      });
      return;
    }

    isTogglingCameraRef.current = true;
    try {
      const access = await checkAndRequestCameraPermission();
      if (!access.granted) {
        setIsCameraOn(false);
        toast.error(access.message, {
          autoClose: 6000,
          toastId: "camera-permission-error",
        });
        return;
      }

      manualCameraAttemptRef.current = true;
      setIsCameraOn(true);
      toast.info("Camera Enabled", {
        autoClose: 1500,
        toastId: "camera-status-toast",
      });
    } finally {
      isTogglingCameraRef.current = false;
    }
  };

  const handlePreviewCameraError = async (error: unknown) => {
    setIsCameraOn(false);
    if (manualCameraAttemptRef.current) {
      manualCameraAttemptRef.current = false;
      const message = await resolveCameraErrorMessage(error);
      toast.error(message, {
        autoClose: 6000,
        toastId: "camera-permission-error",
      });
    }
  };

  const handleGoLive = async () => {
    try {
      setIsStarting(true);

      const title = draftData.title?.trim() || "Live Stream Broadcast";
      const description = draftData.description?.trim() || "";
      const category = draftData.category?.trim() || "";
      const products = draftData.products || [];
      const thumbnail = draftData.thumbnail?.trim() || "";

      const res = await liveSocketService.createLive({
        title,
        description,
        category,
        products,
        thumbnail,
      });

      if (!res.success) {
        toast.error(res.message || res.error || "Failed to start live stream.");
        return;
      }

      const liveId =
        res.data?.live?._id ||
        res.data?.liveId ||
        res.data?._id ||
        res.data?.roomId;

      const hostToken =
        res.data?.token || (res as any)?.token || res.data?.data?.token || "";

      if (typeof window !== "undefined") {
        if (hostToken) {
          sessionStorage.setItem(`hms_token_${liveId}`, hostToken);
          localStorage.setItem(`hms_token_${liveId}`, hostToken);
        }
        sessionStorage.setItem("current_host_live_id", liveId);
        localStorage.setItem("current_host_live_id", liveId);
        sessionStorage.setItem(`host_mic_${liveId}`, isMicOn ? "true" : "false");
        sessionStorage.setItem(`host_camera_${liveId}`, isCameraOn ? "true" : "false");
        const createdLiveObj = res.data?.live;
        const resolvedPoster =
          createdLiveObj?.posterImage ||
          createdLiveObj?.thumbnail ||
          thumbnail;
        if (resolvedPoster && typeof resolvedPoster === "string") {
          try {
            sessionStorage.setItem(`live_thumbnail_${liveId}`, resolvedPoster);
            localStorage.setItem(`live_thumbnail_${liveId}`, resolvedPoster);
          } catch {
            // ignore storage quota errors
          }
        }
        const createdProducts = Array.isArray(res.data?.live?.products)
          ? res.data.live.products.filter(isValidLiveProduct)
          : [];
        if (createdProducts.length > 0) {
          sessionStorage.setItem(`live_products_${liveId}`, JSON.stringify(createdProducts));
        } else {
          sessionStorage.removeItem(`live_products_${liveId}`);
        }
        sessionStorage.removeItem("draft_live_stream");
        localStorage.removeItem("draft_live_stream");
      }

      queryClient.invalidateQueries({ queryKey: ["lives"] });
      router.push(`/live-stream/${liveId}`);
    } catch (error: any) {
      console.error("Failed to start live stream:", error);
      toast.error(error?.message || "Failed to start live stream.");
    } finally {
      setIsStarting(false);
    }
  };

  return (
    <div className="w-full min-h-screen py-4 bg-[#0D121B] flex flex-col justify-between select-none">
      {/* Top Header Bar */}
      <header className="w-full sm:px-10 py-2 flex items-center gap-3 border-b border-white/5 bg-[#0D121B]">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Go Back"
          className="w-9 h-9 rounded-full bg-[#1A2232] hover:bg-[#253046] border border-white/10 flex items-center justify-center text-white transition-all cursor-pointer shadow-sm active:scale-95"
        >
          <IoChevronBack className="text-lg" />
        </button>

        <h1 className="text-base sm:text-lg lg:text-xl font-bold text-white tracking-tight">
          Pre-Stream Setup
        </h1>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-[1180px] mx-auto px-4 sm:px-8 py-8 sm:py-12 flex items-center justify-center">
        <div className="w-full flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-12">
          {/* Video Preview Section */}
          <VideoPreviewCard
            isMicOn={isMicOn}
            isCameraOn={isCameraOn}
            onToggleMic={handleToggleMic}
            onToggleCamera={handleToggleCamera}
            posterImage={draftData.thumbnail}
            onCameraError={handlePreviewCameraError}
          />

          {/* Stream Status & Control Box */}
          <StreamStatusCard
            isMicOn={isMicOn}
            isCameraOn={isCameraOn}
            isStarting={isStarting}
            onGoLive={handleGoLive}
          />
        </div>
      </main>

    </div>
  );
}
