"use client";

export type CameraPermissionState = "granted" | "denied" | "prompt" | "unknown";

export interface CameraAccessResult {
  granted: boolean;
  state: CameraPermissionState;
  deviceId?: string;
  message?: string;
}

export const CAMERA_PERMISSION_DENIED_MESSAGE =
  "Camera access is blocked. Click the camera or site-settings icon in your browser's address bar, set Camera to 'Allow' (no page reload needed), and your camera will be ready to enable.";

export const CAMERA_SYSTEM_DENIED_MESSAGE =
  "Camera access is blocked by your system or browser settings. Allow camera access in your browser and system privacy settings, then try again.";

/**
 * Query browser camera permission state safely across Chrome, Edge, Firefox, and Safari.
 */
export async function getCameraPermissionState(): Promise<CameraPermissionState> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }

  try {
    const status = await navigator.permissions.query({
      name: "camera" as PermissionName,
    });
    if (
      status.state === "granted" ||
      status.state === "denied" ||
      status.state === "prompt"
    ) {
      return status.state;
    }
    return "unknown";
  } catch {
    // Some browsers throw TypeError if "camera" is not supported in permissions.query
    return "unknown";
  }
}

function unwrapMediaError(error: unknown): {
  name: string;
  message: string;
  code?: number;
} {
  const err = error as Record<string, any> | undefined;
  const native = (err?.nativeError as Record<string, any> | undefined) || err;
  const name = String(native?.name || err?.name || "").trim();
  const message = String(
    native?.message || err?.description || err?.message || ""
  ).trim();
  const code = typeof err?.code === "number" ? err.code : undefined;
  return { name, message, code };
}

export function isCameraPermissionDeniedError(error: unknown): boolean {
  const { name, message, code } = unwrapMediaError(error);
  const lowerMsg = message.toLowerCase();
  return (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    code === 3001 ||
    lowerMsg.includes("permission denied") ||
    lowerMsg.includes("permission dismissed") ||
    lowerMsg.includes("not allowed")
  );
}

export function isCameraHardwareBusyError(error: unknown): boolean {
  const { name, code } = unwrapMediaError(error);
  return name === "NotReadableError" || name === "TrackStartError" || code === 3003;
}

/**
 * Translate getUserMedia / 100ms track errors into clear, actionable user-facing messages.
 */
export async function resolveCameraErrorMessage(error: unknown): Promise<string> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return "Camera access is unavailable. Please use a supported browser over a secure (HTTPS) connection.";
  }

  const { name, message, code } = unwrapMediaError(error);
  const lowerMsg = message.toLowerCase();

  if (isCameraPermissionDeniedError(error)) {
    if (lowerMsg.includes("system")) {
      return CAMERA_SYSTEM_DENIED_MESSAGE;
    }
    const currentState = await getCameraPermissionState();
    if (currentState === "prompt" && lowerMsg.includes("dismissed")) {
      return "Camera permission prompt was dismissed. Click the camera button and select 'Allow' when prompted, or enable Camera access in your browser's site settings.";
    }
    return CAMERA_PERMISSION_DENIED_MESSAGE;
  }

  if (name === "NotFoundError" || name === "DevicesNotFoundError" || code === 3002) {
    return "No camera device was found. Please connect a camera and try again.";
  }

  if (isCameraHardwareBusyError(error)) {
    return "Unable to start your camera because it may be in use by another application. Close other apps using the camera and try again.";
  }

  if (
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError" ||
    code === 3004
  ) {
    return "Your camera does not support the requested video settings. Please check your camera settings and try again.";
  }

  if (name === "SecurityError") {
    return "Camera access is blocked due to browser security settings. Ensure you are on HTTPS and allow camera access in browser settings.";
  }

  if (name === "AbortError") {
    return "Camera initialization was interrupted. Please try turning the camera on again.";
  }

  const state = await getCameraPermissionState();
  if (state === "denied") {
    return CAMERA_PERMISSION_DENIED_MESSAGE;
  }

  return "Could not access your camera. Please check your camera connection and browser site permissions, then try again.";
}

/**
 * Check camera permission and verify/request access via getUserMedia when needed.
 */
export async function checkAndRequestCameraPermission(options?: {
  skipStreamIfAlreadyGranted?: boolean;
}): Promise<{
  granted: boolean;
  state: CameraPermissionState;
  deviceId?: string;
  openedProbeStream: boolean;
  message?: string;
}> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return {
      granted: false,
      state: "unknown",
      openedProbeStream: false,
      message:
        "Camera access is unavailable. Please use a supported browser over a secure (HTTPS) connection.",
    };
  }

  const initialState = await getCameraPermissionState();

  // When permission is already granted and 100ms will acquire the stream itself,
  // avoid opening/closing a duplicate MediaStream first; just resolve a valid videoinput deviceId.
  // If enumerateDevices does not yet expose a non-empty deviceId (e.g. right after granting
  // permission in browser settings without reload), fall through to getUserMedia to unlock devices.
  if (initialState === "granted" && options?.skipStreamIfAlreadyGranted) {
    let deviceId: string | undefined;
    try {
      if (typeof navigator.mediaDevices.enumerateDevices === "function") {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === "videoinput");
        if (videoInputs.length === 0) {
          return {
            granted: false,
            state: "granted",
            openedProbeStream: false,
            message:
              "No camera device was found. Please connect a camera and try again.",
          };
        }
        const preferred =
          videoInputs.find((d) => d.deviceId && d.deviceId !== "default") ||
          videoInputs.find((d) => Boolean(d.deviceId));
        deviceId = preferred?.deviceId || undefined;
      }
    } catch {
      // Fallback to getUserMedia probe below
    }

    if (deviceId) {
      return {
        granted: true,
        state: "granted",
        deviceId,
        openedProbeStream: false,
      };
    }
  }

  // Request camera permission / verify getUserMedia access
  let stream: MediaStream | null = null;
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (firstErr: unknown) {
      const { name } = unwrapMediaError(firstErr);
      if (
        name === "OverconstrainedError" ||
        name === "ConstraintNotSatisfiedError"
      ) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      } else {
        throw firstErr;
      }
    }

    const videoTrack = stream.getVideoTracks()[0];
    const deviceId = videoTrack?.getSettings?.().deviceId || undefined;
    stream.getTracks().forEach((track) => track.stop());

    return {
      granted: true,
      state: "granted",
      deviceId,
      openedProbeStream: true,
    };
  } catch (err: unknown) {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    const postState = await getCameraPermissionState();
    const message = await resolveCameraErrorMessage(err);
    return {
      granted: false,
      state: postState,
      openedProbeStream: false,
      message,
    };
  }
}

/**
 * Subscribe to live browser camera permission state changes (e.g. user toggles Allow in site settings without reloading).
 */
export function subscribeToCameraPermissionChanges(
  onChange: (state: CameraPermissionState) => void
): () => void {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return () => {};
  }

  let cancelled = false;
  let permissionStatus: PermissionStatus | null = null;

  const handleChange = () => {
    if (cancelled || !permissionStatus) return;
    const next = permissionStatus.state;
    if (next === "granted" || next === "denied" || next === "prompt") {
      onChange(next);
    } else {
      onChange("unknown");
    }
  };

  navigator.permissions
    .query({ name: "camera" as PermissionName })
    .then((status) => {
      if (cancelled) return;
      permissionStatus = status;
      handleChange();
      if (typeof status.addEventListener === "function") {
        status.addEventListener("change", handleChange);
      } else {
        status.onchange = handleChange;
      }
    })
    .catch(() => {
      // Permissions API for "camera" is unsupported on this browser
    });

  return () => {
    cancelled = true;
    if (permissionStatus) {
      if (typeof permissionStatus.removeEventListener === "function") {
        permissionStatus.removeEventListener("change", handleChange);
      } else if (permissionStatus.onchange === handleChange) {
        permissionStatus.onchange = null;
      }
      permissionStatus = null;
    }
  };
}

/**
 * Acquire a live camera MediaStreamTrack (used when 100ms did not create a primary local video track).
 */
export async function acquireCameraVideoTrack(
  deviceId?: string
): Promise<MediaStreamTrack> {
  const videoConstraints: MediaTrackConstraints = deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    : { width: { ideal: 1280 }, height: { ideal: 720 } };

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
  } catch (firstErr: unknown) {
    const { name } = unwrapMediaError(firstErr);
    if (
      name === "OverconstrainedError" ||
      name === "ConstraintNotSatisfiedError" ||
      name === "NotFoundError"
    ) {
      stream = await navigator.mediaDevices.getUserMedia({ video: true });
    } else {
      throw firstErr;
    }
  }

  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error("No video track returned by camera.");
  }
  return videoTrack;
}

export const MICROPHONE_PERMISSION_DENIED_MESSAGE =
  "Microphone access is blocked. Click the site-settings icon in your browser's address bar, set Microphone to 'Allow', and try unmuting again.";

export async function getMicrophonePermissionState(): Promise<CameraPermissionState> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }

  try {
    const status = await navigator.permissions.query({
      name: "microphone" as PermissionName,
    });
    if (
      status.state === "granted" ||
      status.state === "denied" ||
      status.state === "prompt"
    ) {
      return status.state;
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

export async function resolveMicrophoneErrorMessage(error: unknown): Promise<string> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return "Microphone access is unavailable. Please use a supported browser over a secure (HTTPS) connection.";
  }

  const { name, code } = unwrapMediaError(error);

  if (isCameraPermissionDeniedError(error)) {
    return MICROPHONE_PERMISSION_DENIED_MESSAGE;
  }

  if (name === "NotFoundError" || name === "DevicesNotFoundError" || code === 3002) {
    return "No microphone device was found. Please connect a microphone and try again.";
  }

  if (isCameraHardwareBusyError(error)) {
    return "Unable to access your microphone because it may be in use by another application.";
  }

  const state = await getMicrophonePermissionState();
  if (state === "denied") {
    return MICROPHONE_PERMISSION_DENIED_MESSAGE;
  }

  return "Could not enable your microphone. Please check your microphone connection and browser permissions.";
}

export async function checkAndRequestMicrophonePermission(options?: {
  skipStreamIfAlreadyGranted?: boolean;
}): Promise<{
  granted: boolean;
  state: CameraPermissionState;
  deviceId?: string;
  openedProbeStream: boolean;
  message?: string;
}> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return {
      granted: false,
      state: "unknown",
      openedProbeStream: false,
      message:
        "Microphone access is unavailable. Please use a supported browser over a secure (HTTPS) connection.",
    };
  }

  const initialState = await getMicrophonePermissionState();

  if (initialState === "denied") {
    return {
      granted: false,
      state: "denied",
      openedProbeStream: false,
      message: MICROPHONE_PERMISSION_DENIED_MESSAGE,
    };
  }

  if (initialState === "granted" && options?.skipStreamIfAlreadyGranted) {
    let deviceId: string | undefined;
    try {
      if (typeof navigator.mediaDevices.enumerateDevices === "function") {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioInputs = devices.filter((d) => d.kind === "audioinput");
        if (audioInputs.length === 0) {
          return {
            granted: false,
            state: "granted",
            openedProbeStream: false,
            message:
              "No microphone device was found. Please connect a microphone and try again.",
          };
        }
        const preferred =
          audioInputs.find((d) => d.deviceId && d.deviceId !== "default") ||
          audioInputs.find((d) => Boolean(d.deviceId));
        deviceId = preferred?.deviceId || undefined;
      }
    } catch {
      // Let HMS acquire default audio track
    }

    return {
      granted: true,
      state: "granted",
      deviceId,
      openedProbeStream: false,
    };
  }

  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const audioTrack = stream.getAudioTracks()[0];
    const deviceId = audioTrack?.getSettings?.().deviceId || undefined;
    stream.getTracks().forEach((track) => track.stop());

    return {
      granted: true,
      state: "granted",
      deviceId,
      openedProbeStream: true,
    };
  } catch (err: unknown) {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    const postState = await getMicrophonePermissionState();
    const message = await resolveMicrophoneErrorMessage(err);
    return {
      granted: false,
      state: postState,
      openedProbeStream: false,
      message,
    };
  }
}
