import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { fetchLiveStreamsAPI, hasAuthToken } from "./lives.service";
// export const liveKeys = {
//   all: ["lives"] as const,
// };

export function useLivesQuery(category?: string) {
  const { isAuthenticated, user, accessToken } = useAuth();
  const isLoggedIn = Boolean(isAuthenticated || user || accessToken || hasAuthToken());

  return useQuery({
    queryKey: ["lives", category || "All"],
    queryFn: () => fetchLiveStreamsAPI(category),
    enabled: isLoggedIn,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
}