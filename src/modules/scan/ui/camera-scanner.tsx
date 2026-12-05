"use client";

import { Flashlight, FlashlightOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hasValidCheckDigit, normalizeBarcode, parseGs1 } from "@/shared/domain/barcode";

/** Formats printed on medicine boxes (EAN-13 mostly) plus the common 1D/2D ones. */
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code", "data_matrix"];

/** Same code read this many times in a row before accepting it (drops single-frame misreads). */
const CONFIRMATIONS = 2;

/**
 * Back camera with continuous autofocus: small barcodes need resolution and focus. ZXing decodes
 * in JavaScript, so it gets 720p (1080p makes it too slow on phones); the native detector gets 1080p.
 */
function videoConstraints(native: boolean): MediaTrackConstraints {
  return {
    facingMode: { ideal: "environment" },
    width: { ideal: native ? 1920 : 1280 },
    height: { ideal: native ? 1080 : 720 },
    advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
  };
}

interface DetectedBarcode {
  rawValue: string;
}
interface NativeDetector {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type NativeDetectorCtor = (new (options: { formats: string[] }) => NativeDetector) & {
  getSupportedFormats?: () => Promise<string[]>;
};

/**
 * Live camera barcode reader. Uses the browser's native BarcodeDetector when present (Android Chrome),
 * otherwise ZXing (iPhone Safari, desktop). Calls `onDetected` once per code; the parent unmounts it.
 */
/** Extra data read from the code itself (GS1 DataMatrix on medicine boxes). */
export interface ScanHint {
  expiry?: string | null;
}

export function CameraScanner({ onDetected }: { onDetected: (code: string, hint?: ScanHint) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const doneRef = useRef(false);
  const callbackRef = useRef(onDetected);
  callbackRef.current = onDetected;
  const [error, setError] = useState<string | null>(null);
  const [torch, setTorch] = useState<"unsupported" | "off" | "on">("unsupported");

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let zxingControls: { stop(): void } | null = null;
    let timer = 0;
    let candidate = { code: "", hits: 0 };

    function emit(raw: string) {
      // DataMatrix (GS1): use the product's GTIN as the code and keep the printed expiry.
      const gs1 = parseGs1(raw);
      const code = gs1 ? gs1.gtin : normalizeBarcode(raw);
      if (!code || doneRef.current || !hasValidCheckDigit(code)) return;
      candidate = candidate.code === code ? { code, hits: candidate.hits + 1 } : { code, hits: 1 };
      if (candidate.hits < CONFIRMATIONS) return;
      doneRef.current = true;
      navigator.vibrate?.(60);
      callbackRef.current(code, gs1 ? { expiry: gs1.expiry } : undefined);
    }

    function watchTorch(media: MediaStream) {
      const track = media.getVideoTracks()[0] ?? null;
      trackRef.current = track;
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (caps.torch) setTorch("off");
    }

    async function start() {
      const video = videoRef.current;
      if (!video) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Este navegador no permite usar la cámara. Abrí la app con https o escribí el código.");
        return;
      }
      const Native = (globalThis as unknown as { BarcodeDetector?: NativeDetectorCtor }).BarcodeDetector;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(Boolean(Native)), audio: false });
        if (stopped) return stream.getTracks().forEach((track) => track.stop());
        watchTorch(stream);

        const supported = Native ? ((await Native.getSupportedFormats?.().catch(() => [])) ?? FORMATS) : [];
        const formats = FORMATS.filter((format) => supported.includes(format));

        if (Native && formats.length > 0) {
          video.srcObject = stream;
          await video.play();
          const detector = new Native({ formats });
          const tick = async () => {
            if (stopped || doneRef.current) return;
            try {
              const found = await detector.detect(video);
              if (found[0]?.rawValue) emit(found[0].rawValue);
            } catch {
              /* frame not ready */
            }
            timer = window.setTimeout(tick, 60);
          };
          void tick();
        } else {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
            import("@zxing/browser"),
            import("@zxing/library"),
          ]);
          if (stopped) return;
          const hints = new Map<import("@zxing/library").DecodeHintType, unknown>([
            [
              DecodeHintType.POSSIBLE_FORMATS,
              [
                BarcodeFormat.EAN_13,
                BarcodeFormat.EAN_8,
                BarcodeFormat.UPC_A,
                BarcodeFormat.UPC_E,
                BarcodeFormat.CODE_128,
                BarcodeFormat.CODE_39,
                BarcodeFormat.ITF,
                BarcodeFormat.DATA_MATRIX,
                BarcodeFormat.QR_CODE,
              ],
            ],
            [DecodeHintType.TRY_HARDER, true],
          ]);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 80, delayBetweenScanSuccess: 80 });
          zxingControls = await reader.decodeFromStream(stream, video, (result) => {
            if (result) emit(result.getText());
          });
          if (stopped) zxingControls.stop();
        }
      } catch (cause) {
        const denied = cause instanceof DOMException && cause.name === "NotAllowedError";
        setError(denied ? "Permiso de cámara denegado. Habilitalo en el navegador." : "No se pudo abrir la cámara.");
      }
    }

    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      zxingControls?.stop();
      stream?.getTracks().forEach((track) => track.stop());
      trackRef.current = null;
    };
  }, []);

  async function toggleTorch() {
    const track = trackRef.current;
    if (!track) return;
    const next = torch !== "on";
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next ? "on" : "off");
    } catch {
      setTorch("unsupported");
    }
  }

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-neutral-950">
      <video ref={videoRef} className="size-full object-cover" muted playsInline autoPlay />
      {error ? (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white">{error}</p>
      ) : (
        <>
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="relative h-2/5 w-5/6 rounded-lg border-2 border-white/80">
              <div className="bg-primary absolute inset-x-3 top-1/2 h-0.5 animate-pulse" />
            </div>
          </div>
          <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-white/80">
            Acercá la caja a 10–15 cm, con buena luz
          </p>
          {torch !== "unsupported" && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-label={torch === "on" ? "Apagar linterna" : "Prender linterna"}
              className="absolute top-2 right-2 grid size-10 place-items-center rounded-full bg-black/50 text-white"
            >
              {torch === "on" ? <FlashlightOff className="size-5" /> : <Flashlight className="size-5" />}
            </button>
          )}
        </>
      )}
    </div>
  );
}
