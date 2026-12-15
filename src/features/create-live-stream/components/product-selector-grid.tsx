"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import ProductSelectCard from "./product-select-card";
import { Search, ShoppingCart, RefreshCw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSellerProductsInfiniteQuery } from "../api/seller-products.queries";
import { SelectableProduct } from "../types/create-live-stream.types";

// Number of cards added to the DOM per scroll step (rendering batch, not a data limit)
const RENDER_BATCH_SIZE = 12;
const SEARCH_DEBOUNCE_MS = 300;

interface ProductSelectorGridProps {
  selectedProductIds: string[];
  onChangeSelected: (ids: string[]) => void;
  error?: string;
}

export default function ProductSelectorGrid({
  selectedProductIds,
  onChangeSelected,
  error,
}: ProductSelectorGridProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const { user } = useAuth();

  const userId = (user as any)?._id || (user as any)?.id || "";

  // Debounced search term (input stays instant, filtering is debounced)
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // TanStack infinite query walking the existing paginated API
  const {
    data,
    isLoading,
    isFetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useSellerProductsInfiniteQuery(userId);

  const isRefreshingProducts = isFetching && !isLoading && !isFetchingNextPage;

  // Flatten all fetched pages and de-duplicate by product id
  const displayProducts = useMemo(() => {
    const seen = new Set<string>();
    const list: SelectableProduct[] = [];
    for (const page of data?.pages ?? []) {
      for (const p of page) {
        if (!p?.id || seen.has(p.id)) continue;
        seen.add(p.id);
        list.push(p);
      }
    }
    return list;
  }, [data]);

  const filteredProducts = useMemo(() => {
    const query = debouncedQuery.toLowerCase().trim();
    if (!query) return displayProducts;
    return displayProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.category?.toLowerCase().includes(query)
    );
  }, [displayProducts, debouncedQuery]);

  // Progressive DOM rendering: only `visibleCount` cards are mounted
  const [visibleCount, setVisibleCount] = useState(RENDER_BATCH_SIZE);
  useEffect(() => {
    setVisibleCount(RENDER_BATCH_SIZE);
  }, [debouncedQuery]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );

  const hasMoreRendered = visibleCount < filteredProducts.length;
  const hasMore = hasMoreRendered || !!hasNextPage;

  // IntersectionObserver sentinel for automatic loading
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Jump back to the top of the list when the search term changes
  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [debouncedQuery]);
  const loadingLockRef = useRef(false);

  useEffect(() => {
    loadingLockRef.current = isFetchingNextPage;
  }, [isFetchingNextPage]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || isLoading) return;

    // Observer is re-created whenever the list grows, so if the sentinel is
    // still in view after a batch, the next batch is triggered immediately.
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;

        if (hasMoreRendered) {
          setVisibleCount((c) => c + RENDER_BATCH_SIZE);
        } else if (hasNextPage && !loadingLockRef.current) {
          loadingLockRef.current = true;
          fetchNextPage();
        }
      },
      // Observe relative to the product list's own scroll container
      { root: scrollContainerRef.current, rootMargin: "0px 0px 300px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, hasMoreRendered, hasNextPage, isLoading, fetchNextPage, visibleCount, filteredProducts.length]);

  const selectedSet = useMemo(
    () => new Set(selectedProductIds || []),
    [selectedProductIds]
  );

  const handleToggleProduct = (id: string) => {
    if (selectedProductIds.includes(id)) {
      onChangeSelected(selectedProductIds.filter((pId) => pId !== id));
    } else {
      if (selectedProductIds.length >= 20) {
        return; // Max 20 products
      }
      onChangeSelected([...selectedProductIds, id]);
    }
  };
  

  return (
    <div className="w-full bg-white rounded-[22px] border border-[#E4EDF9] shadow-[0_6px_24px_-8px_rgba(15,43,102,0.07)] p-5 sm:p-6 flex flex-col gap-5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 text-[#135ED8] shrink-0">
            <ShoppingCart className="w-[22px] h-[22px]" strokeWidth={2.1} />
          </div>
          <div className="flex flex-col">
            <h3 className="text-[17px] font-bold text-[#0D1E40] leading-snug tracking-tight">
              Select Products
            </h3>
            <p className="text-[13px] text-[#64748B] mt-0.5">
              Choose the products you want to feature in your live stream.
            </p>
          </div>
        </div>

        {/* Selected Products Counter Pill & Refresh Button */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (!isFetching) {
                void refetch();
              }
            }}
            disabled={isFetching}
            aria-label="Refresh products"
            title="Refresh products"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#F4F8FD] hover:bg-[#E5F0FF] text-[#0B57D0] border border-[#D4E6FF] text-xs font-semibold transition-all cursor-pointer active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingProducts ? "animate-spin" : ""}`} />
            {isRefreshingProducts && <span className="hidden sm:inline">Refreshing...</span>}
          </button>

          {selectedProductIds?.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeSelected([])}
              className="text-xs font-medium text-[#64748B] hover:text-red-500 transition-colors cursor-pointer"
            >
              Clear selection
            </button>
          )}
          <span className="inline-flex items-center px-4 py-2 rounded-full bg-[#E5F0FF] text-[#0B57D0] text-[13px] font-semibold border border-[#D4E6FF] shadow-[0_2px_6px_rgba(11,87,208,0.06)]">
            {selectedProductIds?.length > 0
              ? `${selectedProductIds?.length}/20 Products Selected`
              : "0 Products Selected (Optional)"}
          </span>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative w-full">
        <Search
          className="w-[17px] h-[17px] text-[#64748B] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
          strokeWidth={2}
        />
        <input
          type="text"
          placeholder="Search products..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full h-[44px] pl-11 pr-4 rounded-full border border-[#DCE5F2] bg-white shadow-[0_2px_8px_rgba(15,43,102,0.03)] text-[14px] text-[#1E293B] placeholder:text-[#7C8BA1] outline-none hover:border-[#C5D5EA] focus:border-[#0078E8] focus:ring-[3px] focus:ring-[#0078E8]/12 transition-all"
        />
      </div>

      {/* Independently scrollable product listing (header & search stay fixed above) */}
      <div
        ref={scrollContainerRef}
        className="relative w-full overflow-y-auto overflow-x-hidden overscroll-contain scroll-smooth -mx-1 px-1 py-1 [scrollbar-width:thin] [scrollbar-color:#C9D8EE_transparent]"
        style={{ maxHeight: "max(340px, calc(100dvh - 210px))" }}
      >
      {/* Loading Skeleton State */}
      {isLoading || (isRefreshingProducts && displayProducts.length === 0) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-[320px] rounded-[20px] bg-[#F1F6FD] animate-pulse border border-[#E5EEF9]"
            />
          ))}
        </div>
      ) : filteredProducts?.length > 0 || hasNextPage ? (
        <>
          {/* Product Grid (only the current render window is mounted) */}
          {visibleProducts.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {visibleProducts.map((product) => (
                <ProductSelectCard
                  key={product.id}
                  product={product}
                  isSelected={selectedSet.has(product.id)}
                  onToggle={handleToggleProduct}
                />
              ))}
            </div>
          )}

          {/* Infinite scroll sentinel + subtle loader */}
          {hasMore ? (
            <div
              ref={sentinelRef}
              className="w-full flex items-center justify-center gap-2 py-4 text-[12.5px] font-medium text-[#64748B]"
              aria-live="polite"
            >
              <span className="w-4 h-4 border-2 border-[#0078E8] border-t-transparent rounded-full animate-spin" />
              Loading more products...
            </div>
          ) : (
            filteredProducts.length > RENDER_BATCH_SIZE && (
              <p className="w-full text-center py-2 text-[12px] text-[#94A3B8]">
                You&apos;ve reached the end · {filteredProducts.length} products
              </p>
            )
          )}
        </>
      ) : (
        /* Empty State */
        <div className="w-full min-h-[160px] flex items-center justify-center bg-[#F8FBFF] rounded-[18px] border border-dashed border-[#CBDDF5] py-8">
          <h2 className="font-semibold text-[#0D1E40] text-sm sm:text-base px-2">
            No Products Found
          </h2>
        </div>
      )}
      </div>

      {error && (
        <span className="text-xs font-medium text-red-500 mt-1">
          {error}
        </span>
      )}
    </div>
  );
}
