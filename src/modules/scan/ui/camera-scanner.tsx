"use client";

import { useEffect, useRef, useState } from "react";
import { normalizeBarcode } from "@/shared/domain/barcode";

/** Formats printed on medicine boxes (EAN-13 mostly) plus the common 1D/2D ones. */
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code", "data_matrix"];

interface DetectedBarcode {
  rawValue: string;
}
interface NativeDetector {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type NativeDetectorCtor = new (options: { formats: string[] }) => NativeDetector;

/**
 * Live camera barcode reader. Uses the browser's native BarcodeDetector when present (Android Chrome),
 * otherwise ZXing (iPhone Safari, desktop). Calls `onDetected` once per code; the parent unmounts it.
 */
export function CameraScanner({ onDetected }: { onDetected: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const doneRef = useRef(false);
  const callbackRef = useRef(onDetected);
  callbackRef.current = onDetected;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let zxingControls: { stop(): void } | null = null;
    let raf = 0;

    function emit(raw: string) {
      const code = normalizeBarcode(raw);
      if (!code || doneRef.current) return;
      doneRef.current = true;
      navigator.vibrate?.(60);
      callbackRef.current(code);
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
        if (Native) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
          if (stopped) return;
          video.srcObject = stream;
          await video.play();
          const detector = new Native({ formats: FORMATS });
          const tick = async () => {
            if (stopped || doneRef.current) return;
            try {
              const found = await detector.detect(video);
              if (found[0]?.rawValue) return emit(found[0].rawValue);
            } catch {
              /* frame not ready */
            }
            raf = requestAnimationFrame(tick);
          };
          raf = requestAnimationFrame(tick);
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          if (stopped) return;
          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: "environment" } }, audio: false },
            video,
            (result) => {
              if (result) emit(result.getText());
            },
          );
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
      cancelAnimationFrame(raf);
      zxingControls?.stop();
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-neutral-950">
      <video ref={videoRef} className="size-full object-cover" muted playsInline />
      {error ? (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white">{error}</p>
      ) : (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="relative h-1/3 w-4/5 rounded-lg border-2 border-white/80">
            <div className="bg-primary absolute inset-x-3 top-1/2 h-0.5 animate-pulse" />
          </div>
        </div>
      )}
    </div>
  );
}
