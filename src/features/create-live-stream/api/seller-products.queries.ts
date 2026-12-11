import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { fetchSellerProducts } from "./seller-products.service";
import { SelectableProduct } from "../types/create-live-stream.types";

export const sellerProductKeys = {
  all: ["seller-products"] as const,
  byUser: (userId: string, page: number) => [...sellerProductKeys.all, userId, page] as const,
  infinite: (userId: string) => [...sellerProductKeys.all, userId, "infinite"] as const,
};

export function useSellerProductsQuery(userId: string, page = 1) {
  return useQuery({
    queryKey: sellerProductKeys.byUser(userId, page),
    queryFn: () => fetchSellerProducts(userId, page),
    enabled: !!userId,
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Walks the existing paginated endpoint (`?page=N`) page by page.
 * End-of-data is detected dynamically from the actual responses:
 *  - an empty page, or
 *  - a page that contributes no new (unseen) product IDs
 *    (guards against backends that ignore `page` and repeat data).
 * No total count or page size is assumed.
 */
export function useSellerProductsInfiniteQuery(userId: string) {
  return useInfiniteQuery({
    queryKey: sellerProductKeys.infinite(userId),
    queryFn: ({ pageParam }) => fetchSellerProducts(userId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage: SelectableProduct[], allPages, lastPageParam) => {
      if (!lastPage || lastPage.length === 0) return undefined;

      const seen = new Set<string>();
      for (let i = 0; i < allPages.length - 1; i++) {
        for (const p of allPages[i]) seen.add(p.id);
      }
      const hasNew = lastPage.some((p) => !seen.has(p.id));
      return hasNew ? lastPageParam + 1 : undefined;
    },
    enabled: !!userId,
    staleTime: 1000 * 60 * 5,
  });
}
