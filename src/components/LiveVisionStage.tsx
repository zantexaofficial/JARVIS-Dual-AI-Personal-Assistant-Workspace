import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  QrCode,
  RefreshCw,
  ScanLine,
  Sparkles,
  SwitchCamera,
  Wifi,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import type { AssistantId, ChatAttachment } from '../types.ts';
import type { HologramState } from '../utils/hologram.ts';
import {
  cycleFlashMode,
  toggleCameraFacing,
  type CameraFacingMode,
  type CameraFlashMode,
} from '../utils/composer.ts';
import {
  buildLensFocusPrompt,
  classifyScannedPayload,
  computeLensTapCrop,
  formatVisionReplySnippet,
  shouldStreamLiveVideoFrame,
  type ClassifiedScannedPayload,
} from '../utils/liveVision.ts';
import { Tooltip } from './Tooltip.tsx';

interface LiveVisionStageProps {
  open: boolean;
  assistant: AssistantId;
  assistantName: string;
  accentHex: string;
  orbState: HologramState;
  conn: string;
  muted: boolean;
  interimTranscript?: string;
  latestReplySnippet?: string;
  isDesktopViewport: boolean;
  photoInputId: string;
  onClose: () => void;
  onStreamVideoFrame: (base64Jpeg: string, mimeType?: string) => void;
  onSyncBarcodeContext: (summary: string | null) => void;
  onLensInspect: (opts: {
    displayText: string;
    modelPrompt: string;
    attachments: ChatAttachment[];
  }) => void;
}

interface DetectedBarcodeBox {
  rawValue: string;
  format: string;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
}

interface BarcodeDetectorLike {
  detect: (
    source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  ) => Promise<
    Array<{
      rawValue?: string;
      format?: string;
      boundingBox?: { x: number; y: number; width: number; height: number };
    }>
  >;
}

interface ExtendedCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  pointsOfInterest?: Array<{ x: number; y: number }>;
}

export const LiveVisionStage: React.FC<LiveVisionStageProps> = ({
  open,
  assistant,
  assistantName,
  accentHex,
  orbState,
  conn,
  muted,
  interimTranscript,
  latestReplySnippet,
  isDesktopViewport,
  photoInputId,
  onClose,
  onStreamVideoFrame,
  onSyncBarcodeContext,
  onLensInspect,
}) => {
  const [facing, setFacing] = useState<CameraFacingMode>('environment');
  const [flashMode, setFlashMode] = useState<CameraFlashMode>('off');
  const [hwTorchSupported, setHwTorchSupported] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [flipSpin, setFlipSpin] = useState(0);
  const [screenGlowFlash, setScreenGlowFlash] = useState(false);

  // Google Lens tap-to-identify state
  const [tapReticle, setTapReticle] = useState<{
    xPct: number;
    yPct: number;
    label: string;
    key: number;
  } | null>(null);
  const [scanningPulse, setScanningPulse] = useState(false);

  // Real-time QR / Barcode detection state
  const [detectedCode, setDetectedCode] = useState<ClassifiedScannedPayload | null>(null);
  const [detectedBox, setDetectedBox] = useState<DetectedBarcodeBox | null>(null);
  const [dismissedRawCode, setDismissedRawCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Optional static photo preview inside Lens when webcam is absent or user uploads a frame
  const [fallbackImageUrl, setFallbackImageUrl] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackImgRef = useRef<HTMLImageElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const lastFrameSentAtRef = useRef(0);
  const reticleTimerRef = useRef<number | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const lastSyncedBarcodeRef = useRef<string>('');
  const localPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const isHania = assistant === 'hania';
  const stageBorder = isHania
    ? 'rgba(244, 114, 182, 0.34)'
    : 'rgba(251, 146, 60, 0.34)';

  const stopStream = useCallback(() => {
    const track = trackRef.current;
    if (track) {
      try {
        const caps = track.getCapabilities?.() as ExtendedCapabilities | undefined;
        if (caps?.torch) {
          void track
            .applyConstraints({ advanced: [{ torch: false } as ExtendedConstraintSet] })
            .catch(() => {});
        }
      } catch {
        // Ignore torch teardown errors
      }
      trackRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
  }, []);

  // Initialize native BarcodeDetector once when available
  useEffect(() => {
    if (!open) return;
    let active = true;
    const win = window as unknown as {
      BarcodeDetector?: {
        new (opts?: { formats?: string[] }): BarcodeDetectorLike;
        getSupportedFormats?: () => Promise<string[]>;
      };
    };
    if (!win.BarcodeDetector) {
      detectorRef.current = null;
      return;
    }

    const initDetector = async () => {
      const desired = [
        'qr_code',
        'ean_13',
        'ean_8',
        'upc_a',
        'upc_e',
        'code_128',
        'code_39',
        'data_matrix',
        'aztec',
        'pdf417',
      ];
      try {
        const supported = win.BarcodeDetector?.getSupportedFormats
          ? await win.BarcodeDetector.getSupportedFormats()
          : desired;
        if (!active) return;
        const formats = desired.filter((f) => supported.includes(f));
        detectorRef.current = new win.BarcodeDetector!(
          formats.length > 0 ? { formats } : undefined,
        );
      } catch {
        if (active) detectorRef.current = null;
      }
    };
    void initDetector();
    return () => {
      active = false;
    };
  }, [open]);

  // Start / restart live camera stream
  useEffect(() => {
    if (!open || fallbackImageUrl) {
      stopStream();
      return;
    }

    let cancelled = false;
    setLoading(true);
    setCameraError(null);
    setHwTorchSupported(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setLoading(false);
      setCameraError(
        'Live camera preview is unavailable in this browser. Pick a photo to inspect with Google Lens.',
      );
      return;
    }

    const startCam = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const [videoTrack] = stream.getVideoTracks();
        trackRef.current = videoTrack ?? null;

        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as ExtendedCapabilities;
            setHwTorchSupported(Boolean(caps.torch) && facing === 'environment');
          } catch {
            // Ignore capability inspection failures
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setStreamReady(true);
      } catch (err) {
        if (cancelled) return;
        const errName = (err as { name?: string })?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Allow camera access or load a photo for Lens inspection.',
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraError(
            'No live camera found on this device. Load a photo below to scan with Lens.',
          );
        } else {
          setCameraError('Could not start live video right now. Retry or inspect a photo.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void startCam();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facing, retryNonce, fallbackImageUrl, stopStream]);

  // Sync hardware torch or soft screen light
  useEffect(() => {
    if (!open || fallbackImageUrl) {
      setScreenGlowFlash(false);
      return;
    }
    const wantsTorch = flashMode === 'on';
    if (streamReady && hwTorchSupported && trackRef.current) {
      trackRef.current
        .applyConstraints({
          advanced: [{ torch: wantsTorch } as ExtendedConstraintSet],
        })
        .catch(() => {});
      setScreenGlowFlash(false);
    } else {
      setScreenGlowFlash(wantsTorch);
    }
  }, [open, fallbackImageUrl, streamReady, hwTorchSupported, flashMode]);

  // Reset transient Lens UI when closed
  useEffect(() => {
    if (!open) {
      setDetectedCode(null);
      setDetectedBox(null);
      setDismissedRawCode(null);
      setTapReticle(null);
      setScanningPulse(false);
      setFallbackImageUrl(null);
      lastSyncedBarcodeRef.current = '';
      onSyncBarcodeContext(null);
    }
    return () => {
      if (reticleTimerRef.current !== null) window.clearTimeout(reticleTimerRef.current);
      if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    };
  }, [open, onSyncBarcodeContext]);

  const captureSourceFrame = useCallback(
    (cropRegion?: { sx: number; sy: number; sw: number; sh: number }, maxDim = 768, quality = 0.8): ChatAttachment | null => {
      const video = videoRef.current;
      const img = fallbackImgRef.current;

      let source: HTMLVideoElement | HTMLImageElement | null = null;
      let srcW = 0;
      let srcH = 0;
      let mirrorX = false;

      if (video && streamReady && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        source = video;
        srcW = video.videoWidth;
        srcH = video.videoHeight;
        mirrorX = facing === 'user';
      } else if (img && fallbackImageUrl && img.complete && img.naturalWidth && img.naturalHeight) {
        source = img;
        srcW = img.naturalWidth;
        srcH = img.naturalHeight;
        mirrorX = false;
      }

      if (!source || !srcW || !srcH) return null;

      const sx = cropRegion ? cropRegion.sx : 0;
      const sy = cropRegion ? cropRegion.sy : 0;
      const sw = cropRegion ? cropRegion.sw : srcW;
      const sh = cropRegion ? cropRegion.sh : srcH;

      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      const dw = Math.max(1, Math.round(sw * scale));
      const dh = Math.max(1, Math.round(sh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = dw;
      canvas.height = dh;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, dw, dh);

      if (mirrorX) {
        ctx.translate(dw, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);

      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;

      return {
        id: `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'image',
        name: cropRegion
          ? `Lens-focus-${Date.now().toString(36)}.jpg`
          : `Live-vision-${Date.now().toString(36)}.jpg`,
        mimeType: 'image/jpeg',
        sizeBytes: Math.round((dataUrl.length * 3) / 4),
        dataUrl,
      };
    },
    [facing, fallbackImageUrl, streamReady],
  );

  // Stream 1 FPS live camera frames to Gemini Live session
  useEffect(() => {
    if (!open || (!streamReady && !fallbackImageUrl)) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const canStream = shouldStreamLiveVideoFrame({
        visionActive: open,
        streamReady: streamReady || Boolean(fallbackImageUrl),
        conn,
        tabHidden: typeof document !== 'undefined' && document.hidden,
        lastSentAt: lastFrameSentAtRef.current,
        now,
        intervalMs: 1250,
      });
      if (!canStream) return;
      const frame = captureSourceFrame(undefined, 640, 0.72);
      if (frame?.dataUrl) {
        const commaIdx = frame.dataUrl.indexOf(',');
        const rawBase64 = commaIdx >= 0 ? frame.dataUrl.slice(commaIdx + 1) : '';
        if (rawBase64) {
          lastFrameSentAtRef.current = now;
          onStreamVideoFrame(rawBase64, 'image/jpeg');
        }
      }
    }, 650);

    return () => window.clearInterval(timer);
  }, [open, streamReady, fallbackImageUrl, conn, captureSourceFrame, onStreamVideoFrame]);

  // Real-time QR code & Barcode scanner (~2.2 checks/sec without blocking frame rate)
  useEffect(() => {
    if (!open || (!streamReady && !fallbackImageUrl)) return;
    let running = false;

    const scanTick = async () => {
      if (running || !detectorRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const video = videoRef.current;
      const img = fallbackImgRef.current;

      let source: HTMLVideoElement | HTMLImageElement | null = null;
      let srcW = 0;
      let srcH = 0;
      const mirrored = Boolean(video && streamReady && facing === 'user');

      if (video && streamReady && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        source = video;
        srcW = video.videoWidth;
        srcH = video.videoHeight;
      } else if (img && fallbackImageUrl && img.complete && img.naturalWidth && img.naturalHeight) {
        source = img;
        srcW = img.naturalWidth;
        srcH = img.naturalHeight;
      }
      if (!source || !srcW || !srcH) return;

      running = true;
      try {
        const hits = await detectorRef.current.detect(source);
        const first = hits.find((h) => typeof h.rawValue === 'string' && h.rawValue.trim().length > 0);
        if (first && first.rawValue) {
          const raw = first.rawValue.trim();
          const classified = classifyScannedPayload(raw, first.format || 'qr_code');
          if (raw !== dismissedRawCode) {
            setDetectedCode(classified);
          }
          if (first.boundingBox && srcW > 0 && srcH > 0) {
            const box = first.boundingBox;
            const rawNormX = Math.max(0, Math.min(1, box.x / srcW));
            const normW = Math.max(0.06, Math.min(1, box.width / srcW));
            const normX = mirrored ? Math.max(0, 1 - rawNormX - normW) : rawNormX;
            setDetectedBox({
              rawValue: raw,
              format: first.format || 'qr_code',
              normX,
              normY: Math.max(0, Math.min(1, box.y / srcH)),
              normW,
              normH: Math.max(0.06, Math.min(1, box.height / srcH)),
            });
          } else {
            setDetectedBox(null);
          }
          if (lastSyncedBarcodeRef.current !== raw) {
            lastSyncedBarcodeRef.current = raw;
            onSyncBarcodeContext(`${classified.formatLabel}: ${raw}`);
          }
        } else {
          setDetectedBox(null);
        }
      } catch {
        // Ignore transient detector frame errors
      } finally {
        running = false;
      }
    };

    const interval = window.setInterval(() => {
      void scanTick();
    }, 450);
    return () => window.clearInterval(interval);
  }, [
    open,
    streamReady,
    fallbackImageUrl,
    facing,
    dismissedRawCode,
    onSyncBarcodeContext,
  ]);

  const handleToggleFacing = () => {
    setFlipSpin((n) => n + 1);
    setDetectedBox(null);
    setFacing((prev) => toggleCameraFacing(prev));
  };

  const handleCycleFlash = () => {
    setFlashMode((prev) => {
      const next = cycleFlashMode(prev);
      // Skip 'auto' in live vision torch so tap cleanly toggles On / Off
      return next === 'auto' ? 'off' : next;
    });
  };

  const handleTapLens = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest('[data-vision-hud], button, a, input, label')) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const hasVisualSource = streamReady || Boolean(fallbackImageUrl);

    const video = videoRef.current;
    const img = fallbackImgRef.current;
    const srcW = video && streamReady ? video.videoWidth || 1280 : img?.naturalWidth || 1280;
    const srcH = video && streamReady ? video.videoHeight || 720 : img?.naturalHeight || 720;
    const mirrored = Boolean(video && streamReady && facing === 'user');

    const region = computeLensTapCrop(srcW, srcH, normX, normY, mirrored, 0.45);

    setTapReticle({
      xPct: normX * 100,
      yPct: normY * 100,
      label: hasVisualSource ? `Inspecting ${region.quadrantLabel}` : 'Tap camera retry or pick photo',
      key: Date.now(),
    });
    if (reticleTimerRef.current !== null) window.clearTimeout(reticleTimerRef.current);
    reticleTimerRef.current = window.setTimeout(() => setTapReticle(null), 2800);

    try {
      navigator.vibrate?.(14);
    } catch {
      // Ignore vibration errors
    }

    if (trackRef.current && streamReady) {
      trackRef.current
        .applyConstraints({
          advanced: [{ pointsOfInterest: [{ x: normX, y: normY }] } as ExtendedConstraintSet],
        })
        .catch(() => {});
    }

    if (!hasVisualSource) return;

    const fullShot = captureSourceFrame(undefined, 960, 0.84);
    const cropShot = captureSourceFrame(region, 768, 0.86);
    if (!fullShot) return;

    setScanningPulse(true);
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = window.setTimeout(() => setScanningPulse(false), 1800);

    const atts = cropShot ? [fullShot, cropShot] : [fullShot];
    onLensInspect({
      displayText: detectedCode
        ? `Lens scan (${region.quadrantLabel}) · ${detectedCode.formatLabel}`
        : `Lens focus (${region.quadrantLabel})`,
      modelPrompt: buildLensFocusPrompt({
        quadrantLabel: region.quadrantLabel,
        barcode: detectedCode,
      }),
      attachments: atts,
    });
  };

  const handleSnapScene = () => {
    const shot = captureSourceFrame(undefined, 1152, 0.86);
    if (!shot) return;
    setScanningPulse(true);
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = window.setTimeout(() => setScanningPulse(false), 1800);

    onLensInspect({
      displayText: detectedCode
        ? `Analyze scene & ${detectedCode.formatLabel}`
        : 'Analyze what I am showing',
      modelPrompt: buildLensFocusPrompt({
        quadrantLabel: 'full view',
        barcode: detectedCode,
        customQuestion:
          'Analyze everything clearly visible in this camera view—objects, text, labels, QR/barcodes, or any problem on screen—and summarize what matters most concisely.',
      }),
      attachments: [shot],
    });
  };

  const handlePickLocalLensPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        setFallbackImageUrl(reader.result);
        setCameraError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCopyDetectedCode = async () => {
    if (!detectedCode) return;
    try {
      await navigator.clipboard.writeText(detectedCode.rawValue);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (!open) return null;

  const hasVisualSource = streamReady || Boolean(fallbackImageUrl);
  const flashOn = flashMode === 'on';
  const showScanningSweep = scanningPulse || orbState === 'thinking' || loading;
  const cleanReplySnippet = formatVisionReplySnippet(latestReplySnippet, 180);

  const statusText =
    orbState === 'speaking'
      ? `${assistantName} speaking…`
      : orbState === 'thinking' || scanningPulse
        ? 'Lens analyzing…'
        : interimTranscript
          ? `“${interimTranscript}”`
          : muted
            ? 'Tap to identify'
            : 'Tap object to identify';

  return (
    <div
      data-testid="live-vision-stage"
      className={
        isDesktopViewport
          ? 'jv-vision-enter relative z-[20] flex min-h-0 w-full flex-1 flex-col items-center justify-center px-6 pt-2 pb-3'
          : 'jv-vision-enter absolute inset-0 z-[17] overflow-hidden rounded-[26px]'
      }
    >
      {/* Hidden local photo picker so Lens still works seamlessly even without webcam hardware */}
      <input
        ref={localPhotoInputRef}
        type="file"
        accept="image/*"
        onChange={handlePickLocalLensPhoto}
        className="sr-only"
        tabIndex={-1}
      />

      {/* Theater Viewport Container (flush inside mobile curved sheet; elevated Pro studio card on desktop) */}
      <div
        data-testid="live-vision-feed"
        onClick={handleTapLens}
        className={
          isDesktopViewport
            ? 'relative flex h-full max-h-[540px] w-full max-w-[780px] cursor-crosshair flex-col overflow-hidden rounded-[24px] border bg-[#09080C] shadow-[0_24px_64px_rgba(0,0,0,0.52)] select-none'
            : 'relative h-full w-full cursor-crosshair overflow-hidden rounded-[26px] bg-[#070609] select-none'
        }
        style={{
          borderColor: isDesktopViewport ? stageBorder : undefined,
        }}
      >
        {/* Live Camera Video */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            facing === 'user' ? '-scale-x-100' : ''
          } ${streamReady && !fallbackImageUrl ? 'opacity-100' : 'opacity-0'}`}
        />

        {/* Loaded Photo Lens Preview Fallback (when no live camera or user picked a photo) */}
        {fallbackImageUrl && (
          <img
            ref={fallbackImgRef}
            src={fallbackImageUrl}
            alt="Lens inspection target"
            className="absolute inset-0 h-full w-full object-contain bg-black/90"
          />
        )}

        {/* Front / No-Torch Soft Screen Fill Light Border Glow */}
        {screenGlowFlash && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[4] rounded-[inherit] transition-opacity duration-200"
            style={{
              boxShadow: 'inset 0 0 0 6px rgba(255, 250, 238, 0.92), inset 0 0 70px 20px rgba(255, 246, 224, 0.42)',
            }}
          />
        )}

        {/* Subtle Top & Bottom Cinematic Readability Scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-24 bg-gradient-to-b from-black/65 via-black/28 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-44 bg-gradient-to-t from-black/78 via-black/38 to-transparent"
        />

        {/* Ambient Google Lens Viewfinder Corner Framing */}
        {hasVisualSource && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-5 z-[6] sm:inset-7"
          >
            <span
              className="absolute top-0 left-0 h-5 w-5 rounded-tl-lg border-t-2 border-l-2 opacity-65"
              style={{ borderColor: accentHex }}
            />
            <span
              className="absolute top-0 right-0 h-5 w-5 rounded-tr-lg border-t-2 border-r-2 opacity-65"
              style={{ borderColor: accentHex }}
            />
            <span
              className={`absolute left-0 h-5 w-5 rounded-bl-lg border-b-2 border-l-2 opacity-65 transition-[bottom] duration-200 ${
                cleanReplySnippet || detectedCode ? 'bottom-32 sm:bottom-28' : 'bottom-16'
              }`}
              style={{ borderColor: accentHex }}
            />
            <span
              className={`absolute right-0 h-5 w-5 rounded-br-lg border-b-2 border-r-2 opacity-65 transition-[bottom] duration-200 ${
                cleanReplySnippet || detectedCode ? 'bottom-32 sm:bottom-28' : 'bottom-16'
              }`}
              style={{ borderColor: accentHex }}
            />
          </div>
        )}

        {/* Smooth Sweeping Google Lens Laser Beam during analysis */}
        {showScanningSweep && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-[7] h-24 overflow-hidden"
            style={{ height: '100%' }}
          >
            <div
              className="jv-lens-sweep h-24 w-full"
              style={{
                background: `linear-gradient(180deg, transparent 0%, ${accentHex}2E 65%, ${accentHex}88 96%, transparent 100%)`,
                borderBottom: `1.5px solid ${accentHex}`,
              }}
            />
          </div>
        )}

        {/* Auto-Detected QR / Barcode Live Tracking Bounding Box */}
        {detectedBox && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-[8] rounded-xl border-2 transition-all duration-150"
            style={{
              left: `${detectedBox.normX * 100}%`,
              top: `${detectedBox.normY * 100}%`,
              width: `${detectedBox.normW * 100}%`,
              height: `${detectedBox.normH * 100}%`,
              borderColor: '#34D399',
              boxShadow: '0 0 22px rgba(52, 211, 153, 0.45), inset 0 0 12px rgba(52, 211, 153, 0.18)',
            }}
          />
        )}

        {/* Animated Google Lens Tap-to-Identify Crosshair Reticle */}
        {tapReticle && (
          <div
            key={tapReticle.key}
            data-testid="live-vision-tap-reticle"
            aria-hidden="true"
            className="pointer-events-none absolute z-[11]"
            style={{ left: `${tapReticle.xPct}%`, top: `${tapReticle.yPct}%` }}
          >
            <div
              className="jv-lens-ripple absolute top-0 left-0 h-20 w-20 rounded-full border-2"
              style={{ borderColor: accentHex }}
            />
            <div
              className="jv-lens-reticle absolute top-0 left-0 flex h-16 w-16 items-center justify-center rounded-2xl border-2 bg-white/12 backdrop-blur-[2px]"
              style={{
                borderColor: '#FFFFFF',
                boxShadow: `0 0 26px ${accentHex}`,
              }}
            >
              <Sparkles size={18} className="text-white drop-shadow" />
            </div>
            <div
              className="absolute top-10 left-0 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/18 bg-black/82 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-md backdrop-blur-md"
            >
              {tapReticle.label}
            </div>
          </div>
        )}

        {/* Top Studio HUD Controls (Live Vision Badge + Rotate + Flash + Close) */}
        <div
          data-vision-hud
          className="absolute inset-x-0 top-0 z-[12] flex items-center justify-between gap-2 px-3.5 pt-3 sm:px-4 sm:pt-3.5"
        >
          <div className="flex min-w-0 items-center gap-2 rounded-full border border-white/18 bg-black/48 px-3 py-1.5 text-white backdrop-blur-xl">
            <span
              className="h-2 w-2 shrink-0 rounded-full animate-pulse"
              style={{ backgroundColor: streamReady ? '#34D399' : accentHex }}
              aria-hidden="true"
            />
            <span className="truncate text-[11.5px] font-bold tracking-[0.06em] uppercase">
              {fallbackImageUrl ? 'Lens Photo' : 'Live Vision'}
            </span>
            {streamReady && (
              <span className="hidden rounded-full bg-white/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-white/85 sm:inline">
                {facing === 'environment' ? 'REAR' : 'FRONT'} · QR READY
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Tooltip content={flashOn ? 'Turn flash off' : 'Turn flash / light on'} side="bottom">
              <button
                type="button"
                data-testid="live-vision-flash-btn"
                onClick={handleCycleFlash}
                aria-label={flashOn ? 'Turn flash off' : 'Turn flash on'}
                aria-pressed={flashOn}
                className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-xl transition-all"
                style={{
                  backgroundColor: flashOn ? accentHex : 'rgba(0, 0, 0, 0.48)',
                  borderColor: flashOn ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.2)',
                  color: '#FFFFFF',
                }}
              >
                {flashOn ? <Zap size={17} /> : <ZapOff size={17} />}
              </button>
            </Tooltip>

            <Tooltip
              content={facing === 'environment' ? 'Switch to front camera' : 'Switch to rear camera'}
              side="bottom"
            >
              <button
                type="button"
                data-testid="live-vision-rotate-btn"
                onClick={handleToggleFacing}
                aria-label="Rotate camera"
                className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/48 text-white backdrop-blur-xl hover:bg-black/65"
              >
                <SwitchCamera
                  size={17}
                  className="transition-transform duration-300"
                  style={{ transform: `rotate(${flipSpin * 180}deg)` }}
                />
              </button>
            </Tooltip>

            <Tooltip content="Exit Live Vision" side="bottom">
              <button
                type="button"
                data-testid="live-vision-close-btn"
                onClick={onClose}
                aria-label="Close Live Vision"
                className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/48 text-white backdrop-blur-xl hover:bg-black/65"
              >
                <X size={17} />
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Center Fallback Overlay (Loading or Camera Unavailable) */}
        {!hasVisualSource && (
          <div
            data-vision-hud
            className="absolute inset-0 z-[10] flex flex-col items-center justify-center px-6 text-center text-white"
          >
            <div
              className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/18 bg-white/8 backdrop-blur-xl"
              style={{ boxShadow: `0 12px 32px ${accentHex}28` }}
            >
              {loading ? (
                <RefreshCw size={24} className="animate-spin" style={{ color: accentHex }} />
              ) : (
                <Camera size={24} style={{ color: accentHex }} />
              )}
            </div>
            <h3 className="m-0 text-[16px] font-bold tracking-[-0.01em]">
              {loading ? 'Starting Live Vision…' : `${assistantName} Live Vision`}
            </h3>
            <p className="mt-1.5 max-w-[320px] text-[12.5px] leading-relaxed text-white/75">
              {cameraError ||
                'Connecting your camera for real-time object detection, OCR text reading, and QR scanning.'}
            </p>
            {!loading && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  data-testid="live-vision-retry-btn"
                  onClick={() => {
                    setFallbackImageUrl(null);
                    setRetryNonce((n) => n + 1);
                  }}
                  className="jv-press jv-focus inline-flex h-10 items-center gap-1.5 rounded-full border border-white/22 bg-white/14 px-4 text-[12.5px] font-semibold text-white backdrop-blur-xl hover:bg-white/22"
                >
                  <RefreshCw size={14} />
                  <span>Retry camera</span>
                </button>
                <button
                  type="button"
                  data-testid="live-vision-pick-photo-btn"
                  onClick={() => localPhotoInputRef.current?.click()}
                  className="jv-press jv-focus inline-flex h-10 items-center gap-1.5 rounded-full border-0 px-4 text-[12.5px] font-semibold text-white shadow-lg"
                  style={{ backgroundColor: accentHex }}
                >
                  <ImageIcon size={14} />
                  <span>Inspect a photo</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Bottom Interactive Lens Dock (QR Pill + Live Caption + Snap/Analyze Action) */}
        <div
          data-vision-hud
          className="absolute inset-x-0 bottom-0 z-[20] flex flex-col items-center gap-2 px-3.5 pb-4 sm:px-5 sm:pb-4"
        >
          {/* Auto-Detected QR / Barcode Google Lens Card */}
          {detectedCode && (
            <div
              data-testid="live-vision-qr-pill"
              className="jv-qr-pop flex w-full max-w-[460px] items-center gap-2.5 rounded-2xl border border-emerald-400/35 bg-black/72 px-3 py-2 text-white shadow-[0_14px_34px_rgba(0,0,0,0.5)] backdrop-blur-2xl"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300">
                {detectedCode.kind === 'wifi' ? (
                  <Wifi size={16} />
                ) : (
                  <QrCode size={16} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold tracking-wider text-emerald-300 uppercase">
                  {detectedCode.formatLabel} Detected
                </div>
                <div className="truncate text-[12.5px] font-semibold text-white">
                  {detectedCode.displayValue}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyDetectedCode()}
                  aria-label="Copy detected code"
                  className="jv-press jv-focus flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
                >
                  {copiedCode ? <Check size={14} className="text-emerald-300" /> : <Copy size={14} />}
                </button>
                {detectedCode.safeHref && (
                  <a
                    href={detectedCode.safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open scanned link"
                    className="jv-press jv-focus flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
                  >
                    <ExternalLink size={14} />
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleSnapScene}
                  className="jv-press jv-focus inline-flex h-8 items-center gap-1 rounded-xl border-0 px-2.5 text-[11.5px] font-semibold text-white"
                  style={{ backgroundColor: accentHex }}
                >
                  <Sparkles size={12} />
                  <span>Ask</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDismissedRawCode(detectedCode.rawValue);
                    setDetectedCode(null);
                  }}
                  aria-label="Dismiss code card"
                  className="jv-press jv-focus flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-white/70 hover:text-white"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}

          {/* Latest AI Response Snippet inside Live Vision so user reads & hears smoothly */}
          {cleanReplySnippet && !detectedCode && (
            <div
              data-testid="live-vision-reply-snippet"
              className="max-w-[540px] rounded-2xl border border-white/18 bg-black/76 px-3.5 py-2 text-center shadow-[0_10px_28px_rgba(0,0,0,0.42)] backdrop-blur-xl"
            >
              <p className="m-0 line-clamp-2 text-[12px] leading-[1.42] text-white/95">
                {cleanReplySnippet}
              </p>
            </div>
          )}

          {/* Lens Bottom Status & Snap/Analyze Pill Row */}
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 rounded-full border border-white/20 bg-black/72 px-3 py-1.5 text-[12px] text-white/95 shadow-md backdrop-blur-xl">
              <ScanLine size={14} style={{ color: accentHex }} className="shrink-0" />
              <span className="truncate font-medium">{statusText}</span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {fallbackImageUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setFallbackImageUrl(null);
                    setRetryNonce((n) => n + 1);
                  }}
                  className="jv-press jv-focus inline-flex h-10 items-center gap-1.5 rounded-full border border-white/24 bg-black/72 px-3 text-[12px] font-semibold text-white shadow-md backdrop-blur-xl hover:bg-black/85"
                >
                  <Camera size={14} />
                  <span>Live cam</span>
                </button>
              )}

              {hasVisualSource ? (
                <button
                  type="button"
                  data-testid="live-vision-snap-btn"
                  onClick={handleSnapScene}
                  className="jv-press jv-focus inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 px-3.5 text-[12.5px] font-semibold text-white shadow-lg backdrop-blur-xl"
                  style={{
                    backgroundColor: accentHex,
                    boxShadow: `0 6px 20px ${accentHex}55`,
                  }}
                >
                  <Sparkles size={14} />
                  <span>Scan &amp; Ask</span>
                </button>
              ) : (
                <label
                  htmlFor={photoInputId}
                  className="jv-press jv-focus inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-white/22 bg-white/12 px-3.5 text-[12px] font-semibold text-white backdrop-blur-xl hover:bg-white/20"
                >
                  <ImageIcon size={14} />
                  <span>Attach photo</span>
                </label>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
