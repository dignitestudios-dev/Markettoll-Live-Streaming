import axios from "axios";
import Cookies from "js-cookie";
import { toast } from "react-toastify";
import { BASE_URL } from "@/api/api";

const axiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

axiosInstance.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    if (!config.headers.Authorization) {
      const token =
        Cookies.get("auth-token") ||
        localStorage.getItem("auth-token") ||
        (() => {
          try {
            const userStr = localStorage.getItem("user") || localStorage.getItem("auth-user");
            return userStr ? JSON.parse(userStr)?.token : null;
          } catch {
            return null;
          }
        })();

      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
  }
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== "undefined") {
      localStorage.removeItem("auth-token");
      localStorage.removeItem("auth-user");
      localStorage.removeItem("user");
      Cookies.remove("user");
      Cookies.remove("auth-token");
      document.cookie = "auth-token=; path=/; max-age=0";

      if (window.location.pathname !== "/auth/login" && window.location.pathname !== "/login") {
        sessionStorage.setItem("session_expired", "true");
        window.location.href = "/auth/login";
      } else {
        toast.error("Session expired. Please log in again.", {
          toastId: "session-expired",
        });
      }
    }

    const message = error.response?.data?.message ?? error.message;
    return Promise.reject(new Error(message));
  }
);

export default axiosInstance;
