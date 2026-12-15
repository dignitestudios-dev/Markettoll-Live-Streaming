"use client";

import { fetchLiveStreamsAPI } from "@/features/home/api/lives.service";
import queryClient from "@/lib/query-client";
import React, { useEffect, useRef, useState } from "react";
import {
  IoCartOutline,
  IoHeartOutline,
  IoStarSharp,
  IoPeopleSharp,
  IoRefreshOutline,
  IoAddOutline,
} from "react-icons/io5";

export interface LiveProductItem {
  id: string;
  title: string;
  price: number;
  originalPrice?: number;
  discount?: string;
  image: string;
  quantity?: number;
  quantitySold?: number;
  soldCount?: string;
  uploaderRole?: string;
  uploaderName?: string;
}

interface LiveProductsCarouselProps {
  products?: LiveProductItem[];
  addedToCartIds?: string[];
  onAddToCart?: (product: LiveProductItem) => void;
  onRefresh?: () => void | Promise<void>;
  isLoading?: boolean;
  isRefreshing?: boolean;
  showAddToCart?: boolean;
  canAddProducts?: boolean;
  onAddProducts?: () => void;
}

export default function LiveProductsCarousel({
  products = [],
  addedToCartIds = [],
  onAddToCart,
  onRefresh,
  isLoading = false,
  isRefreshing: externalRefreshing = false,
  showAddToCart = true,
  canAddProducts = false,
  onAddProducts,
}: LiveProductsCarouselProps) {
  const [localRefreshing, setLocalRefreshing] = useState(false);
  const isBusy = localRefreshing || externalRefreshing;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  // Show "Scroll for more" only when the product container actually overflows
  // (horizontal strip → scrollWidth > clientWidth; also checks scrollHeight > clientHeight).
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) {
      setHasOverflow(false);
      return;
    }

    const measure = () => {
      const overflowing =
        el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
      setHasOverflow((prev) => (prev === overflowing ? prev : overflowing));
    };

    measure();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
      Array.from(el.children).forEach((child) => observer!.observe(child));
    }
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [products, isLoading, isBusy]);

  if ((!products || products.length === 0) && !canAddProducts && !isLoading && !isBusy) {
    return null;
  }

  const handleRefresh = async () => {
    if (isBusy) return;
    setLocalRefreshing(true);
    try {
      if (onRefresh) {
        await onRefresh();
      } else {
        await queryClient.invalidateQueries({ queryKey: ["lives"] });
      }
    } catch (error) {
      console.error("Failed to refresh live products:", error);
    } finally {
      setLocalRefreshing(false);
    }
  };

  return (
    <div className="w-full bg-[#111723] p-4 border-t border-white/10 select-none">
      {/* Section Header */}
      <div className="flex items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <span className="text-[#0098EA] text-sm">🛒</span>
          <h3 className="text-white text-xs sm:text-sm font-bold tracking-tight">
            Live Products ({products.length})
          </h3>
        </div>

        <div className="flex items-center gap-3">
          {products.length > 0 && hasOverflow && (
            <span className="text-[11px] text-gray-400 font-medium hover:text-white cursor-pointer transition-colors">
              Scroll for more &rarr;
            </span>
          )}

          {canAddProducts && onAddProducts && (
            <button
              type="button"
              onClick={onAddProducts}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#0098EA] hover:bg-[#0082c9] active:scale-95 text-white text-[11px] sm:text-xs font-bold shadow-md transition-all cursor-pointer"
            >
              <IoAddOutline className="text-sm sm:text-base" />
              <span>Add Products</span>
            </button>
          )}

          {/* Refresh Button */}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isBusy}
            aria-label="Refresh products"
            title="Refresh live products"
            className="flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-full bg-[#0098EA]/15 border border-[#0098EA]/30 text-[#0098EA] hover:bg-[#0098EA] hover:border-[#0098EA] hover:text-white active:scale-95 transition-all duration-200 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
          >
            <IoRefreshOutline
              className={`text-sm sm:text-base ${isBusy ? "animate-spin" : ""}`}
            />
            {isBusy && (
              <span className="text-[11px] font-semibold hidden sm:inline">
                Refreshing...
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Horizontal Scroll Product Cards */}
      {(isLoading || isBusy) && products.length === 0 ? (
        <div className="flex items-center gap-3 overflow-x-auto pb-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={`live-prod-skeleton-${i}`}
              className="w-[170px] sm:w-[190px] h-[250px] shrink-0 bg-[#1A2232] border border-white/10 rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="w-full py-6 px-4 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] flex flex-col sm:flex-row items-center justify-center gap-3 text-center sm:text-left">
          <p className="text-xs text-gray-400">
            No products featured in this live stream yet.
          </p>
          {canAddProducts && onAddProducts && (
            <button
              type="button"
              onClick={onAddProducts}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0098EA]/15 hover:bg-[#0098EA] text-[#0098EA] hover:text-white border border-[#0098EA]/40 text-xs font-bold transition-all cursor-pointer"
            >
              <IoAddOutline className="text-sm" />
              Add Your Products
            </button>
          )}
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="flex items-center gap-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-white/10"
        >
        {products.map((prod) => {
          const roleLower = prod.uploaderRole?.toLowerCase().trim() || "";
          const isHostProduct = roleLower === "host";
          const isCohostProduct =
            roleLower === "co-host" ||
            roleLower === "cohost" ||
            roleLower === "co_host";

          const roleLabel = isHostProduct
            ? "Host"
            : isCohostProduct
            ? "Co-Host"
            : prod.uploaderRole;

          const RoleIcon = isHostProduct
            ? IoStarSharp
            : isCohostProduct
            ? IoPeopleSharp
            : null;

          // Single source of truth for role styling — used once on the image,
          // so we don't repeat the same badge twice on one card.
          const roleBadgeClasses = isHostProduct
            ? "bg-gradient-to-r from-[#0098EA] to-[#00B4FF] text-white"
            : isCohostProduct
            ? "bg-gradient-to-r from-[#8B5CF6] to-[#A78BFA] text-white"
            : "bg-slate-700/90 text-slate-100";

          return (
            <div
              key={prod.id}
              className="w-[170px] sm:w-[190px] shrink-0 bg-[#1A2232] border border-white/10 rounded-2xl p-2.5 text-white flex flex-col justify-between shadow-lg group hover:border-[#0098EA]/50 transition-all"
            >
              {/* Image Container */}
              <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-black/40 mb-2 flex items-center justify-center">
                {prod.image ? (
                  <img
                    src={prod.image}
                    alt={prod.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <span className="text-[11px] text-gray-500 font-medium">No Image</span>
                )}
                {/* Discount Tag - Top Left */}
                {prod.discount && (
                  <span className="absolute top-2 left-2 z-10 bg-[#FF3B30] text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-md">
                    {prod.discount}
                  </span>
                )}

                {/* Uploader Role Badge — Bottom Right so it never collides with discount */}
                {roleLabel && (
                  <span
                    className={`absolute bottom-2 right-2 z-10 flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full shadow-md ring-1 ring-white/20 backdrop-blur-md ${roleBadgeClasses}`}
                  >
                    {RoleIcon && <RoleIcon className="text-[10px]" />}
                    {roleLabel}
                  </span>
                )}

                {/* Subtle bottom gradient so the role badge always has clear contrast */}
                <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" />
              </div>

              {/* Title & Price & Uploader info */}
              <div className="flex flex-col gap-1">
                {prod.uploaderName && (
                  <span
                    className="text-[10px] text-gray-400 font-medium truncate"
                    title={prod.uploaderName}
                  >
                    by <span className="text-gray-300">{prod.uploaderName}</span>
                  </span>
                )}

                <h4 className="text-xs font-semibold text-white truncate leading-tight">
                  {prod.title}
                </h4>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-sm font-bold text-white">
                    ${typeof prod.price === "number" ? prod.price.toFixed(2) : prod.price}
                  </span>
                  {prod.originalPrice && (
                    <span className="text-[10px] text-gray-400 line-through">
                      ${typeof prod.originalPrice === "number" ? prod.originalPrice.toFixed(2) : prod.originalPrice}
                    </span>
                  )}
                </div>
                {/* Stock & Sold Row */}
                {(prod.quantity !== undefined || prod.quantitySold !== undefined || (prod.soldCount && prod.soldCount !== "0")) && (
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    {prod.quantity !== undefined && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-medium text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                        <span className="w-1 h-1 rounded-full bg-emerald-400" />
                        Stock: <span className="font-bold text-emerald-300">{prod.quantity}</span>
                      </span>
                    )}
                    {(prod.quantitySold !== undefined || (prod.soldCount && prod.soldCount !== "0")) && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-medium text-slate-300 bg-white/10 px-1.5 py-0.5 rounded border border-white/10">
                        Sold: <span className="font-bold text-white">{prod.quantitySold ?? prod.soldCount}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons (Viewer Only) */}
              {showAddToCart && (
                <div className="flex items-center gap-1.5 mt-2.5">
                  <button
                    type="button"
                    onClick={() => onAddToCart && onAddToCart(prod)}
                    className="flex-1 py-1.5 bg-[#0098EA] hover:bg-[#0082c9] active:scale-95 text-white text-xs font-bold rounded-xl transition-all shadow-md flex items-center justify-center gap-1 cursor-pointer"
                  >
                    {addedToCartIds.some((id) => String(id).trim() === String(prod.id).trim()) ? (
                      "Added"
                    ) : (
                      <><IoCartOutline className="text-sm" /> Add to Cart</>
                    )}
                  </button>
                  {/* <button
                    type="button"
                    className="p-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl transition-colors cursor-pointer"
                  >
                    <IoHeartOutline className="text-xs" />
                  </button> */}
                </div>
              )}
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
}
