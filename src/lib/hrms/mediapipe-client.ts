import type { FaceLandmarker, FaceLandmarkerOptions, WasmFileset } from "@mediapipe/tasks-vision";

const ASSET_BASE_PATH = "/employee/hrms/mediapipe/1.4.0";
const MODULE_BOOTSTRAP_PATH = `${ASSET_BASE_PATH}/vision-bootstrap.mjs`;
const WASM_BASE_PATH = `${ASSET_BASE_PATH}/wasm`;
const MODEL_PATH = `${ASSET_BASE_PATH}/models/face_landmarker.task`;

type MediaPipeModule = typeof import("@mediapipe/tasks-vision");

declare global {
  interface Window {
    __makextraMediaPipeVision?: MediaPipeModule;
  }
}

let modulePromise: Promise<MediaPipeModule> | null = null;

function loadMediaPipeModule() {
  if (window.__makextraMediaPipeVision) return Promise.resolve(window.__makextraMediaPipeVision);
  if (!modulePromise) {
    modulePromise = new Promise<MediaPipeModule>((resolve, reject) => {
      const script = document.createElement("script");
      script.type = "module";
      script.src = MODULE_BOOTSTRAP_PATH;
      script.async = true;
      script.addEventListener("load", () => {
        const vision = window.__makextraMediaPipeVision;
        if (vision) resolve(vision);
        else reject(new Error("The local module loaded without exposing the MediaPipe Tasks Vision exports."));
      }, { once: true });
      script.addEventListener("error", () => {
        script.remove();
        reject(new Error("The local MediaPipe browser module could not be fetched."));
      }, { once: true });
      document.head.appendChild(script);
    }).catch((error: unknown) => {
      modulePromise = null;
      throw new Error("The local face-guidance module could not be loaded. Refresh the page and retry.", { cause: error });
    });
  }
  return modulePromise;
}

export async function createLocalFaceLandmarker(options: { outputFacialTransformationMatrixes?: boolean } = {}): Promise<FaceLandmarker> {
  if (typeof window === "undefined") {
    throw new Error("Face guidance can only be initialized in a browser.");
  }

  let vision: MediaPipeModule;
  try {
    vision = await loadMediaPipeModule();
  } catch (error) {
    throw new Error("The local face-guidance module could not be loaded. Refresh the page and retry.", { cause: error });
  }

  let files: WasmFileset;
  try {
    files = await vision.FilesetResolver.forVisionTasks(WASM_BASE_PATH);
  } catch (error) {
    throw new Error("Local face-guidance WASM assets could not be loaded. Refresh the page and retry.", { cause: error });
  }

  const createOptions: FaceLandmarkerOptions = {
    baseOptions: { modelAssetPath: MODEL_PATH, delegate: "GPU" },
    runningMode: "VIDEO",
    numFaces: 2,
    minFaceDetectionConfidence: 0.6,
    minFacePresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
    outputFacialTransformationMatrixes: options.outputFacialTransformationMatrixes,
  };

  try {
    return await vision.FaceLandmarker.createFromOptions(files, createOptions);
  } catch {
    try {
      return await vision.FaceLandmarker.createFromOptions(files, {
        ...createOptions,
        baseOptions: { modelAssetPath: MODEL_PATH, delegate: "CPU" },
      });
    } catch (error) {
      throw new Error("The local face model could not be initialized. Check that the model and WASM assets are available, then retry.", { cause: error });
    }
  }
}

export type LocalFaceLandmarker = FaceLandmarker;
