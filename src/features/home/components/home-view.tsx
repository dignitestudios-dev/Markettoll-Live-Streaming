"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import HomeHeader from "./home-header";
import CategoryBar from "./category-bar";
import LiveStreamCard from "./live-stream-card";
import { LiveProduct, LiveStream } from "../types/home.types";
import { useLivesQuery } from "../api/lives.queries";
import { useAuth } from "@/hooks/use-auth";
import { extractProductImageUrl, hasAuthToken, isValidLiveProduct } from "../api/lives.service";
import { liveSocketService } from "@/features/live-stream/services/live-socket.service";
import { IoClose, IoRefreshOutline } from "react-icons/io5";
import { Eye, VideoOff, Radio } from "lucide-react";

export default function HomeView() {
  const router = useRouter();
  const { isAuthenticated, user, accessToken } = useAuth();
  const isLoggedIn = Boolean(isAuthenticated || user || accessToken || hasAuthToken());
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [activeStreamModal, setActiveStreamModal] = useState<LiveStream | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [modalThumbFailed, setModalThumbFailed] = useState<boolean>(false);
  const [modalAvatarFailed, setModalAvatarFailed] = useState<boolean>(false);

  useEffect(() => {
    setModalThumbFailed(false);
    setModalAvatarFailed(false);
  }, [activeStreamModal?.id, activeStreamModal?.thumbnail, activeStreamModal?.streamerAvatar]);

  // Fetch lives via React Query useLivesQuery hook with active category
  const {
    data: rawLives,
    isLoading,
    isFetching,
    refetch,
  } = useLivesQuery(selectedCategory);

  const isFetchingRef = useRef(isFetching);
  useEffect(() => {
    isFetchingRef.current = isFetching;
  }, [isFetching]);

  const handleRefreshStreams = useCallback(() => {
    if (!isLoggedIn || isFetchingRef.current) return;
    void refetch();
  }, [isLoggedIn, refetch]);

  // Real-time socket updates for created/ended streams (single guarded refetch, no duplicate calls)
  useEffect(() => {
    if (!isLoggedIn) return;
    liveSocketService.connect();
    const handleLivesUpdated = () => {
      if (!isFetchingRef.current) {
        void refetch();
      }
    };

    liveSocketService.on("live:ended", handleLivesUpdated);
    liveSocketService.on("live:created", handleLivesUpdated);

    return () => {
      liveSocketService.off("live:ended", handleLivesUpdated);
      liveSocketService.off("live:created", handleLivesUpdated);
    };
  }, [isLoggedIn, refetch]);

  const streams: LiveStream[] = useMemo(() => {
    if (Array.isArray(rawLives)) {
      return rawLives
        ?.filter((item: any) => {
          if (item.status === "ended" || item.status === "closed") return false;
          if (!selectedCategory || selectedCategory === "All") return true;

          const itemCat =
            typeof item.category === "object" && item.category !== null
              ? (item.category as any)?.name || (item.category as any)?.title || ""
              : typeof item.category === "string"
              ? item.category
              : "";

          return String(itemCat).toLowerCase().trim() === selectedCategory.toLowerCase().trim();
        })
        .map((item: any) => {
          const categoryName =
            typeof item.category === "object" && item.category !== null
              ? (item.category as any)?.name || (item.category as any)?.title || ""
              : typeof item.category === "string" && item.category.trim()
              ? item.category.trim()
              : "";

          const products: LiveProduct[] = Array.isArray(item.products)
            ? item.products
                .filter(isValidLiveProduct)
                .map((rawP: any, idx: number) => {
                  const p = rawP?.product && typeof rawP.product === "object" ? rawP.product : rawP;
                  const imageUrl = extractProductImageUrl(rawP);
                  const title = p.name || p.title || "";

                  // Extract pricing object if available
                  const pricing = rawP?.pricing || p?.pricing || rawP?.product?.pricing;
                  const discountObj = pricing?.discount || rawP?.discount || p?.discount;

                  // Selling / effective price
                  let priceNum: number = 0;
                if (pricing?.discountedPrice !== undefined && pricing?.discountedPrice !== null) {
                  priceNum = typeof pricing.discountedPrice === "number" ? pricing.discountedPrice : parseFloat(pricing.discountedPrice) || 0;
                } else if (p?.discountedPrice !== undefined && p?.discountedPrice !== null) {
                  priceNum = typeof p.discountedPrice === "number" ? p.discountedPrice : parseFloat(p.discountedPrice) || 0;
                } else if (p?.price !== undefined && p?.price !== null) {
                  priceNum = typeof p.price === "number" ? p.price : parseFloat(p.price) || 0;
                } else if (rawP?.price !== undefined && rawP?.price !== null) {
                  priceNum = typeof rawP.price === "number" ? rawP.price : parseFloat(rawP.price) || 0;
                }

                // Original / pre-discount price
                let origPriceNum: number | undefined = undefined;
                if (pricing?.originalPrice !== undefined && pricing?.originalPrice !== null) {
                  origPriceNum = typeof pricing.originalPrice === "number" ? pricing.originalPrice : parseFloat(pricing.originalPrice) || undefined;
                } else if (p?.originalPrice !== undefined && p?.originalPrice !== null) {
                  origPriceNum = typeof p.originalPrice === "number" ? p.originalPrice : parseFloat(p.originalPrice) || undefined;
                } else if (rawP?.originalPrice !== undefined && rawP?.originalPrice !== null) {
                  origPriceNum = typeof rawP.originalPrice === "number" ? rawP.originalPrice : parseFloat(rawP.originalPrice) || undefined;
                }

                // Format discount badge
                let discount: string | undefined = undefined;
                if (discountObj && discountObj.status !== "INACTIVE") {
                  if (discountObj.type === "PERCENTAGE" && discountObj.value !== undefined) {
                    discount = `-${discountObj.value}%`;
                  } else if (discountObj.type === "FIXED_AMOUNT" && discountObj.value !== undefined) {
                    discount = `-$${discountObj.value}`;
                  }
                }

                if (!discount && pricing?.discountAmount !== undefined && pricing.discountAmount > 0) {
                  discount = `-$${pricing.discountAmount}`;
                }

                if (!discount && typeof p?.discount === "string" && p.discount.trim()) {
                  discount = p.discount.startsWith("-") ? p.discount : `-${p.discount}`;
                } else if (!discount && origPriceNum && origPriceNum > priceNum) {
                  const pct = Math.round(((origPriceNum - priceNum) / origPriceNum) * 100);
                  if (pct > 0) {
                    discount = `-${pct}%`;
                  }
                }

                // Quantity (Stock) and Quantity Sold
                const quantity =
                  typeof p?.quantity === "number"
                    ? p.quantity
                    : typeof rawP?.quantity === "number"
                    ? rawP.quantity
                    : typeof p?.stock === "number"
                    ? p.stock
                    : typeof rawP?.stock === "number"
                    ? rawP.stock
                    : p?.quantity !== undefined && !isNaN(Number(p.quantity))
                    ? Number(p.quantity)
                    : rawP?.quantity !== undefined && !isNaN(Number(rawP.quantity))
                    ? Number(rawP.quantity)
                    : undefined;

                const quantitySold =
                  typeof p?.quantitySold === "number"
                    ? p.quantitySold
                    : typeof rawP?.quantitySold === "number"
                    ? rawP.quantitySold
                    : p?.quantitySold !== undefined && !isNaN(Number(p.quantitySold))
                    ? Number(p.quantitySold)
                    : rawP?.quantitySold !== undefined && !isNaN(Number(rawP.quantitySold))
                    ? Number(rawP.quantitySold)
                    : typeof p?.soldCount === "number"
                    ? p.soldCount
                    : typeof rawP?.soldCount === "number"
                    ? rawP.soldCount
                    : p?.soldCount !== undefined && !isNaN(Number(p.soldCount))
                    ? Number(p.soldCount)
                    : undefined;

                return {
                  id: p._id || p.id || rawP._id || rawP.id || `p-${idx}`,
                  image: imageUrl,
                  discount: discount || "",
                  title: title,
                  price: `$${priceNum.toFixed(2)}`,
                  originalPrice: origPriceNum ? `$${origPriceNum.toFixed(2)}` : undefined,
                  quantity,
                  quantitySold,
                };
              })
            : [];

          return {
            id: item._id || item.id || "",
            streamerName: (typeof item.host === "object" ? item.host?.name : "") || "Host",
            streamerAvatar:
              (typeof item.host === "object"
                ? item.host?.profileImage || item.host?.avatar || ""
                : "") || "",
            category: categoryName,
            title: item.title || "Live Shopping Stream",
            description: typeof item.description === "string" ? item.description.trim() : "",
            viewerCount: String(item.viewerCount || 0),
            thumbnail:
              (typeof item?.thumbnail === "string" && item.thumbnail.trim()) ||
              (typeof item?.posterImage === "string" && item.posterImage.trim()) ||
              "",
            products: products,
            isLive: item.status === "live" || !item.status,
            duration: "Live Now",
          };
        });
    }
    return [];
  }, [rawLives, selectedCategory]);

  const handleJoinStreamRoom = async (liveId: string) => {
    if (joiningId) return; // prevent double-click
    setJoiningId(liveId);
    try {
      const rawRes = await liveSocketService.joinLive(liveId);
      const res = Array.isArray(rawRes) ? rawRes[0] : rawRes;
      if (res && res.success === false) {
        const errorMsg = String(res.error || res.message || "").toLowerCase();
        if (
          res.error === "LIVE_ALREADY_ENDED" ||
          res.error === "LIVE_NOT_FOUND"
        ) {
          toast.error(res.message || "This stream is no longer active.");
          setJoiningId(null);
          return;
        }
        // ignore "already joined" — viewer may still navigate
        if (!errorMsg.includes("already")) {
          toast.error(res.message || "Failed to join live stream.");
          setJoiningId(null);
          return;
        }
      }

      // Persist viewer token so live-stream-page-view skips a second joinLive call
      const token = res?.data?.token || res?.token || "";
      if (token && typeof window !== "undefined") {
        sessionStorage.setItem(`viewer_join_token_${liveId}`, token);
        // Also persist host/live data if available
        const hostId = res?.data?.live?.host?._id || res?.data?.live?.host;
        if (hostId) {
          sessionStorage.setItem(`live_host_id_${liveId}`, typeof hostId === "string" ? hostId : hostId._id);
        }
        const joinedPoster =
          res?.data?.live?.posterImage ||
          res?.data?.live?.thumbnail ||
          activeStreamModal?.thumbnail ||
          "";
        if (typeof joinedPoster === "string" && joinedPoster.trim()) {
          try {
            sessionStorage.setItem(`live_thumbnail_${liveId}`, joinedPoster.trim());
          } catch {
            // ignore storage quota errors
          }
        }
        // Persist products from joinLive socket response
        const liveProducts = res?.data?.live?.products ?? res?.data?.products;
        if (Array.isArray(liveProducts)) {
          const validLiveProducts = liveProducts.filter(isValidLiveProduct);
          if (validLiveProducts.length > 0) {
            sessionStorage.setItem(`live_products_${liveId}`, JSON.stringify(validLiveProducts));
          } else {
            sessionStorage.removeItem(`live_products_${liveId}`);
          }
        }
      }
    } catch (err) {
      console.warn("Socket join error:", err);
    }
    setActiveStreamModal(null);
    router.push(`/live-stream/${liveId}`);
  };
  return (
    <div className="w-full padding-x py-6 bg-white min-h-[calc(100vh-88px)] flex flex-col">
      <div className="max-w-7xl w-full mx-auto space-y-4 flex-1 flex flex-col">
        {/* Welcome Header */}
        <HomeHeader />

        {/* Category Bar */}
        <CategoryBar
          activeCategory={selectedCategory}
          onSelectCategory={(cat) => {
            if (cat === selectedCategory) {
              handleRefreshStreams();
              return;
            }
            setSelectedCategory(cat);
          }}
          isRefreshingStreams={isFetching}
        />

        {/* Section Heading & Refresh Indicator */}
        <div className="pt-4 pb-2 flex items-center justify-between gap-3">
          <h2 className="text-xl sm:text-[28px] font-bold text-[#003DAC] tracking-tight leading-[35px]">
            Join now and shop exclusive deals 
          </h2>

          <button
            type="button"
            onClick={handleRefreshStreams}
            disabled={isFetching}
            aria-label="Refresh live streams"
            title="Refresh live streams"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F4F8FD] hover:bg-[#E6F0FC] text-[#003DAC] border border-[#DCE8F8] text-xs font-semibold transition-all cursor-pointer active:scale-95 disabled:opacity-65 disabled:cursor-not-allowed shrink-0"
          >
            <IoRefreshOutline
              className={`text-base text-[#0098EA] ${isFetching ? "animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">
              {isFetching ? "Refreshing..." : "Refresh"}
            </span>
          </button>
        </div>

        {/* Grid of Live Streams from API */}
        {isLoading || (isFetching && streams.length === 0) ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6 pt-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[320px] bg-gray-100 animate-pulse rounded-2xl border border-gray-200"
              />
            ))}
          </div>
        ) : streams.length > 0 ? (
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6 pt-2 transition-opacity duration-200 ${
              isFetching ? "opacity-75" : "opacity-100"
            }`}
          >
            {streams?.map((stream) => (
              <LiveStreamCard
                key={stream.id}
                stream={stream}
                onCardClick={(s) => setActiveStreamModal(s)}
              />
            ))}
          </div>
        ) : (
          <div className="w-full flex-1 min-h-[300px] flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl">
            <div className="w-14 h-14 rounded-full flex items-center justify-center mb-3 text-gray-400">
              <VideoOff className="w-12 h-12 text-[#003DAC]" />
            </div>
            <h2 className="text-gray-700 font-semibold text-lg">
              No Active Streams
            </h2>
            <p className="text-gray-500 font-normal text-sm mt-1 max-w-sm">
              It looks like there are no live streams right now. Check back soon or try another category.
            </p>
          </div>
        )}
      </div>

      {/* Stream Quick View Modal */}
      {activeStreamModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative border border-gray-100 select-none">
            <button
              type="button"
              onClick={() => setActiveStreamModal(null)}
              className="absolute top-4 right-4 z-20 bg-black/50 hover:bg-black/70 text-white p-2 rounded-full transition cursor-pointer"
            >
              <IoClose className="w-5 h-5" />
            </button>

            <div className="relative h-48 sm:h-56 w-full shrink-0 bg-black overflow-hidden">
              {activeStreamModal.thumbnail && !modalThumbFailed ? (
                <img
                  src={activeStreamModal.thumbnail}
                  alt={activeStreamModal.title}
                  onError={() => setModalThumbFailed(true)}
                  className="w-full h-full object-cover opacity-90"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0B1933] via-[#11326E] to-[#0078D4] flex flex-col items-center justify-center gap-2 relative">
                  <div className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/20 flex items-center justify-center shadow-lg mb-3">
                    <Radio className="w-6 h-6 text-white" />
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />

              <div className="absolute top-4 left-4 flex items-center gap-2">
                <span className="bg-[#FF3B30] text-white text-xs font-black px-3 py-1 rounded-full uppercase tracking-wider animate-pulse">
                  🔴 LIVE NOW
                </span>
                {/* <span className="bg-black/60 text-white text-xs font-medium px-2.5 py-1 rounded-full flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5" />
                  {activeStreamModal.viewerCount}
                </span> */}
              </div>

              <div className="absolute bottom-4 left-4 right-4 text-white">
                <h3 className="text-lg font-bold line-clamp-1">
                  {activeStreamModal.title}
                </h3>
                {activeStreamModal.description && (
                  <p className="text-xs text-white/80 line-clamp-1 mt-0.5">
                    {activeStreamModal.description}
                  </p>
                )}
                <div className="flex items-center gap-2 mt-1.5">
                  {activeStreamModal.streamerAvatar && !modalAvatarFailed ? (
                    <img
                      src={activeStreamModal.streamerAvatar}
                      alt={activeStreamModal.streamerName}
                      onError={() => setModalAvatarFailed(true)}
                      className="w-6 h-6 rounded-full object-cover border border-white"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-[#0078E8] border border-white text-white text-[10px] font-bold flex items-center justify-center">
                      {(activeStreamModal.streamerName || "H").trim().charAt(0).toUpperCase() || "H"}
                    </div>
                  )}
                  <span className="text-xs font-semibold opacity-90">
                    {activeStreamModal.streamerName}
                  </span>
                  {activeStreamModal.category && (
                    <span className="text-xs opacity-70">
                      • {activeStreamModal.category}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col px-5 pt-4 pb-3 gap-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 shrink-0">
                Featured Live Products ({activeStreamModal.products.length})
              </h4>
              {activeStreamModal.products.length > 0 ? (
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-1">
                    {activeStreamModal.products.map((prod) => (
                      <div
                        key={prod.id}
                        className="flex flex-col gap-1.5 bg-gray-50 p-2 rounded-xl border border-gray-100 group hover:border-[#0098EA]/40 transition-colors"
                      >
                        <div className="relative aspect-square rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center">
                          {prod.image ? (
                            <img
                              src={prod.image}
                              alt={prod.title || "product"}
                              className="w-full h-full object-cover group-hover:scale-105 transition"
                            />
                          ) : (
                            <span className="text-[10px] text-gray-400 font-medium">No Image</span>
                          )}
                          {prod.discount && (
                            <span className="absolute top-1 left-1 bg-[#FF3B30] text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow-xs z-10">
                              {prod.discount}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span
                            className="text-xs font-semibold text-gray-800 truncate"
                            title={prod.title}
                          >
                            {prod.title}
                          </span>
                          <div className="flex items-baseline gap-1.5 mt-0.5">
                            <span className="text-xs font-bold text-[#0098EA]">
                              {prod.price}
                            </span>
                            {prod.originalPrice && (
                              <span className="text-[10px] text-gray-400 line-through">
                                {prod.originalPrice}
                              </span>
                            )}
                          </div>
                          {/* Stock & Sold Badges */}
                          {(prod.quantity !== undefined || prod.quantitySold !== undefined) && (
                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                              {prod.quantity !== undefined && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 leading-none">
                                  <span className="w-1 h-1 rounded-full bg-emerald-500" />
                                  Stock: {prod.quantity}
                                </span>
                              )}
                              {prod.quantitySold !== undefined && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/60 leading-none">
                                  Sold: {prod.quantitySold}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-gray-50 rounded-xl text-center text-xs text-gray-400 font-medium">
                  No products listed for this stream.
                </div>
              )}
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-gray-100 bg-white">
              <button
                type="button"
                onClick={() => handleJoinStreamRoom(activeStreamModal.id)}
                disabled={joiningId === activeStreamModal.id}
                className="w-full py-2.5 bg-[#0098EA] hover:bg-blue-600 disabled:opacity-70 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition shadow-sm cursor-pointer flex items-center justify-center gap-2"
              >
                {joiningId === activeStreamModal.id ? (
                  <>
                    <span className="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    Joining...
                  </>
                ) : (
                  "Join Stream Room"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
