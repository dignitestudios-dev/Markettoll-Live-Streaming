"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Cookies from "js-cookie";
import { toast } from "react-toastify";
import { useAppDispatch } from "@/store";
import { setCredentials } from "@/store/slices/auth.slice";
import { useLoginMutation } from "@/features/auth/api/auth.mutations";
import { loginSchema, LoginInput } from "@/features/auth/schemas/login.schema";
import { sendFcmToken } from "@/features/auth/api/auth.service";
import { getFcmToken } from "@/firebase/getFcmToken";

export function useLogin() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const [showPassword, setShowPassword] = useState(false);
  const [fcmToken, setFcmToken] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [isTokenLoading, setIsTokenLoading] = useState(false);
  const [hasProcessedToken, setHasProcessedToken] = useState(false);

  const { mutateAsync: login, isPending } = useLoginMutation();

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  useEffect(() => {
    if (typeof window === "undefined" || hasProcessedToken) return;

    const urlParams = new URLSearchParams(window.location.search);
    const urlToken = urlParams.get("token");

    if (urlToken && urlToken.trim() !== "") {
      setHasProcessedToken(true);
      setIsTokenLoading(true);
      setErrorMessage("");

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
          // Save complete user object in cookies and localStorage
          Cookies.set("user", JSON.stringify(parsedUser));
          localStorage.setItem("user", JSON.stringify(parsedUser));
          localStorage.setItem("auth-user", JSON.stringify(parsedUser));

          // Save auth token in cookies and localStorage
          Cookies.set("auth-token", parsedUser.token);
          localStorage.setItem("auth-token", parsedUser.token);

          // Dispatch Redux credentials with the complete user object
          dispatch(setCredentials({ user: parsedUser, accessToken: parsedUser.token }));
          toast.success("Logged in successfully via SSO!");

          // Send FCM token in background without blocking navigation
          if (fcmToken && parsedUser.token) {
            sendFcmToken(fcmToken, parsedUser.token).catch(() => { });
          }

          // Redirect (prefer active reconnected host stream if present)
          const activeHostLiveId = sessionStorage.getItem("current_host_live_id");
          const urlParams = new URLSearchParams(window.location.search);
          const redirectParam = urlParams.get("redirect");
          const targetPath = activeHostLiveId
            ? `/live-stream/${activeHostLiveId}`
            : redirectParam || (parsedUser.role === "client" ? "/" : "/dashboard");
          router.push(targetPath);
        } else {
          const msg = "Invalid or incomplete user object in SSO token";
          setErrorMessage(msg);
          toast.error(msg);
        }
      } catch (error) {
        console.error("Failed to parse SSO token:", error);
        const msg = "Malformed SSO token data";
        setErrorMessage(msg);
        toast.error(msg);
      }

      // Clean the URL query parameter using the History API so the URL becomes clean
      const url = new URL(window.location.href);
      url.searchParams.delete("token");
      window.history.replaceState({}, "", url.pathname + url.search);
      setIsTokenLoading(false);
    }
  }, [router, dispatch, hasProcessedToken, fcmToken]);

  useEffect(() => {
    const token = Cookies.get("auth-token") || (typeof window !== "undefined" ? localStorage.getItem("auth-token") : "");
    if (token) {
      const timer = setTimeout(() => {
        const activeHostLiveId = sessionStorage.getItem("current_host_live_id");
        if (activeHostLiveId) {
          router.replace(`/live-stream/${activeHostLiveId}`);
          return;
        }
        const urlParams = new URLSearchParams(window.location.search);
        const redirectParam = urlParams.get("redirect");
        router.replace(redirectParam || "/");
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [router]);

  useEffect(() => {

    async function getFcm() {
      try {
        const token = await getFcmToken();
        if (token) {
          setFcmToken(token);
        }
      } catch (err) {
        console.error("Error getting FCM token:", err);
      }
    }
    getFcm();

  }, []);

  const onSubmit = async (values: LoginInput) => {
    setErrorMessage("");
    try {
      const response = await login(values);

      if (response?.success || response?.data) {
        const userData = response?.data;
        const jwtToken = userData?.token || response?.token || response?.accessToken || "";

        // 1. Set Cookies & LocalStorage immediately
        Cookies.set("user", JSON.stringify(userData));
        localStorage.setItem("user", JSON.stringify(userData));
        localStorage.setItem("auth-user", JSON.stringify(userData));
        if (jwtToken) {
          Cookies.set("auth-token", jwtToken);
          localStorage.setItem("auth-token", jwtToken);
        }

        // 2. Dispatch Redux credentials
        dispatch(setCredentials({ user: userData as any, accessToken: jwtToken }));
        form.reset();

        // 3. Send FCM token in background without blocking navigation
        if (fcmToken && jwtToken) {
          sendFcmToken(fcmToken, jwtToken).catch(() => { });
        }

        // 4. Instant navigation (prefer active reconnected host stream if present)
        const activeHostLiveId = sessionStorage.getItem("current_host_live_id");
        const urlParams = new URLSearchParams(window.location.search);
        const redirectParam = urlParams.get("redirect");
        const targetPath = activeHostLiveId
          ? `/live-stream/${activeHostLiveId}`
          : redirectParam || (userData?.role === "client" ? "/" : "/dashboard");
        router.push(targetPath);
      } else {
        const msg = response?.message || "Login failed";
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || "Something went wrong";
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  return {
    form,
    onSubmit: form.handleSubmit(onSubmit),
    isPending,
    errorMessage,
    showPassword,
    setShowPassword,
    toggleShowPassword: () => setShowPassword((prev) => !prev),
    fcmToken,
    isTokenLoading,
  };
}
