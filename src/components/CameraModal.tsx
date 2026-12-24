import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  Grid3x3,
  Image as ImageIcon,
  RotateCcw,
  SwitchCamera,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import type { ChatAttachment } from '../types.ts';
import {
  computeCameraCropRect,
  cycleFlashMode,
  MAX_CHAT_IMAGES,
  toggleCameraFacing,
  type CameraFacingMode,
  type CameraFlashMode,
} from '../utils/composer.ts';

interface CameraModalProps {
  open: boolean;
  accentHex: string;
  photoInputId: string;
  cameraInputId: string;
  attachedCount: number;
  lastAttachedThumb?: string;
  onClose: () => void;
  onCapture: (attachment: ChatAttachment) => void;
}

interface ExtendedCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  zoom?: { min?: number; max?: number; step?: number };
}

interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  zoom?: number;
  pointsOfInterest?: Array<{ x: number; y: number }>;
}

const ZOOM_PRESETS = [1, 1.5, 2] as const;

export const CameraModal: React.FC<CameraModalProps> = ({
  open,
  accentHex,
  photoInputId,
  cameraInputId,
  attachedCount,
  lastAttachedThumb,
  onClose,
  onCapture,
}) => {
  const [facing, setFacing] = useState<CameraFacingMode>('environment');
  const [flashMode, setFlashMode] = useState<CameraFlashMode>('off');
  const [gridEnabled, setGridEnabled] = useState(false);
  const [zoom, setZoom] = useState<number>(1);
  const [hwTorchSupported, setHwTorchSupported] = useState(false);
  const [hwZoomRange, setHwZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [streamReady, setStreamReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [captured, setCaptured] = useState<ChatAttachment | null>(null);
  const [flashPulse, setFlashPulse] = useState(false);
  const [screenFlashActive, setScreenFlashActive] = useState(false);
  const [flipSpin, setFlipSpin] = useState(0);
  const [focusRing, setFocusRing] = useState<{ x: number; y: number; key: number } | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const glassPill =
    'border border-white/22 bg-white/12 text-white backdrop-blur-2xl shadow-[0_10px_30px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.26)] transition-all hover:bg-white/18 active:scale-95';

  const stopStream = useCallback(() => {
    const track = trackRef.current;
    if (track) {
      try {
        const caps = track.getCapabilities?.() as ExtendedCapabilities | undefined;
        if (caps?.torch) {
          void track.applyConstraints({
            advanced: [{ torch: false } as ExtendedConstraintSet],
          }).catch(() => {});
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

  const applyTorchConstraint = useCallback(async (enabled: boolean) => {
    const track = trackRef.current;
    if (!track) return;
    try {
      const caps = track.getCapabilities?.() as ExtendedCapabilities | undefined;
      if (!caps?.torch) return;
      await track.applyConstraints({
        advanced: [{ torch: enabled } as ExtendedConstraintSet],
      });
    } catch {
      // Ignore if device refuses torch update
    }
  }, []);

  // Start / restart camera when modal opens, camera flips, or user retries
  useEffect(() => {
    if (!open || captured) {
      stopStream();
      return;
    }

    let cancelled = false;
    setLoading(true);
    setCameraError(null);
    setHwTorchSupported(false);
    setHwZoomRange(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setLoading(false);
      setCameraError(
        'Live camera preview is unavailable in this browser. Open your device camera or choose a photo from gallery.',
      );
      return;
    }

    const requestCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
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
            if (caps.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max > 1) {
              setHwZoomRange({ min: caps.zoom.min ?? 1, max: caps.zoom.max });
            }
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
        const name = (err as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was declined. Allow camera access or use the device camera below.',
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('No camera was detected on this device.');
        } else {
          setCameraError('Could not start the live camera right now. Try again or pick a photo.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void requestCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facing, retryNonce, captured, stopStream]);

  // Sync hardware torch for rear camera when Flash is set to "on"
  useEffect(() => {
    if (!open || captured || !streamReady || !hwTorchSupported) return;
    void applyTorchConstraint(flashMode === 'on');
  }, [open, captured, streamReady, hwTorchSupported, flashMode, applyTorchConstraint]);

  // Sync hardware zoom when supported
  useEffect(() => {
    if (!streamReady || !hwZoomRange || !trackRef.current) return;
    const clamped = Math.max(hwZoomRange.min, Math.min(hwZoomRange.max, zoom));
    trackRef.current
      .applyConstraints({ advanced: [{ zoom: clamped } as ExtendedConstraintSet] })
      .catch(() => {});
  }, [zoom, streamReady, hwZoomRange]);

  // Reset ephemeral state whenever modal opens/closes
  useEffect(() => {
    if (!open) {
      stopStream();
      setCaptured(null);
      setZoom(1);
      setCameraError(null);
      setFocusRing(null);
      setScreenFlashActive(false);
      setFlashPulse(false);
      setCapturing(false);
      setCaptureNotice(null);
    }
    return () => {
      if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, [open, stopStream]);

  const handleToggleFacing = () => {
    setZoom(1);
    setFlipSpin((n) => n + 1);
    setFacing((prev) => toggleCameraFacing(prev));
  };

  const handleTapFocus = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!streamReady || captured || cameraError) return;
    if ((e.target as HTMLElement | null)?.closest('[data-camera-hud], button, label, a')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    setFocusRing({ x: e.clientX - rect.left, y: e.clientY - rect.top, key: Date.now() });
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => setFocusRing(null), 950);

    const track = trackRef.current;
    if (track) {
      track
        .applyConstraints({
          advanced: [{ pointsOfInterest: [{ x: relX, y: relY }] } as ExtendedConstraintSet],
        })
        .catch(() => {});
    }
  };

  const captureFrameNow = useCallback((): ChatAttachment | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;

    const digitalZoom = hwZoomRange ? 1 : zoom;
    const { sx, sy, sw, sh } = computeCameraCropRect(
      video.videoWidth,
      video.videoHeight,
      digitalZoom,
    );

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const dw = Math.max(1, Math.round(sw * scale));
    const dh = Math.max(1, Math.round(sh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill white base so any unrendered alpha region never turns pure black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, dw, dh);

    if (facing === 'user') {
      ctx.translate(dw, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;

    return {
      id: `cam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'image',
      name: `Camera-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: Math.round((dataUrl.length * 3) / 4),
      dataUrl,
    };
  }, [facing, zoom, hwZoomRange]);

  const handleShutter = useCallback(() => {
    if (!streamReady || capturing || captured) return;
    setCapturing(true);
    try {
      navigator.vibrate?.(18);
    } catch {
      // Ignore vibration API restrictions
    }

    const useScreenFlash =
      flashMode === 'on' ? facing === 'user' || !hwTorchSupported : flashMode === 'auto' && facing === 'user';

    if (useScreenFlash) {
      setScreenFlashActive(true);
    } else {
      setFlashPulse(true);
    }

    const delayMs = useScreenFlash ? 130 : 40;
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      const shot = captureFrameNow();
      setScreenFlashActive(false);
      setFlashPulse(false);
      setCapturing(false);
      if (shot) {
        setCaptureNotice(null);
        setCaptured(shot);
      } else {
        setCaptureNotice('Camera frame wasn’t ready yet — please tap capture again.');
      }
    }, delayMs);
  }, [streamReady, capturing, captured, flashMode, facing, hwTorchSupported, captureFrameNow]);

  const handleAcceptCaptured = useCallback(() => {
    if (!captured) return;
    onCapture(captured);
    onClose();
  }, [captured, onCapture, onClose]);

  // Keyboard shortcuts (Escape closes/retakes, Space/Enter captures/accepts)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (captured) setCaptured(null);
        else onClose();
      } else if (e.key === ' ' || e.key === 'Enter') {
        if ((e.target as HTMLElement)?.closest('button, label, a')) return;
        e.preventDefault();
        if (captured) handleAcceptCaptured();
        else if (streamReady) handleShutter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, captured, streamReady, onClose, handleShutter, handleAcceptCaptured]);

  if (!open || typeof document === 'undefined') return null;

  const isMirrored = facing === 'user';
  const digitalScale = hwZoomRange ? 1 : zoom;

  return createPortal(
    <div
      data-testid="camera-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Camera"
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen items-stretch justify-center overflow-hidden bg-[#060403] md:items-center md:bg-black/78 md:p-5 md:backdrop-blur-md"
      onClick={onClose}
    >
      {/* Full-Screen Curved Glass Camera Canvas */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-white/10 bg-black shadow-[0_24px_80px_rgba(0,0,0,0.75)] md:h-[min(860px,92dvh)] md:max-w-[520px] md:rounded-[36px] md:border-white/16"
      >
        {/* Live Viewfinder / Captured Photo Canvas */}
        <div
          className="relative flex-1 overflow-hidden bg-[#0D0A08]"
          onClick={handleTapFocus}
        >
          {captured ? (
            <img
              src={captured.dataUrl}
              alt="Captured photo preview"
              className="h-full w-full object-cover"
            />
          ) : cameraError ? (
            <div
              className="flex h-full w-full flex-col items-center justify-center px-6 text-center"
              style={{
                background:
                  'radial-gradient(460px 360px at 50% 35%, rgba(232,116,46,0.16), transparent 72%), #0B0806',
              }}
            >
              <div className="w-full max-w-[320px] rounded-[28px] border border-white/16 bg-white/8 p-6 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/16 bg-white/10 text-white">
                  <Camera size={26} strokeWidth={1.7} />
                </div>
                <h2 className="mt-4 text-[17px] font-semibold tracking-tight text-white">
                  Camera unavailable
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-white/70">
                  {cameraError}
                </p>

                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setRetryNonce((n) => n + 1)}
                    className="jv-press jv-focus flex h-11 w-full items-center justify-center gap-2 rounded-full border-0 text-[13.5px] font-semibold text-white"
                    style={{
                      backgroundColor: accentHex,
                      boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
                    }}
                  >
                    <RotateCcw size={15} />
                    <span>Try again</span>
                  </button>

                  <label
                    htmlFor={cameraInputId}
                    className="jv-press flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-white/18 bg-white/10 text-[13.5px] font-semibold text-white backdrop-blur-xl"
                  >
                    <Camera size={15} />
                    <span>Open device camera</span>
                  </label>

                  <label
                    htmlFor={photoInputId}
                    className="jv-press flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-transparent text-[13px] font-medium text-white/78 hover:text-white"
                  >
                    <ImageIcon size={15} />
                    <span>Choose from gallery</span>
                  </label>
                </div>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover transition-transform duration-300 ease-out"
                style={{
                  transform: `${isMirrored ? 'scaleX(-1) ' : ''}scale(${digitalScale})`,
                }}
              />

              {/* Subtle loading overlay before stream frames arrive */}
              {loading && !streamReady && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-sm">
                  <div className="flex flex-col items-center gap-2.5 text-white/85">
                    <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-white" />
                    <span className="text-[12.5px] font-medium tracking-wide">
                      Starting camera…
                    </span>
                  </div>
                </div>
              )}

              {/* Optional Rule-of-Thirds Hairline Grid */}
              {gridEnabled && (
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  <div className="absolute top-0 bottom-0 left-1/3 w-px bg-white/22" />
                  <div className="absolute top-0 bottom-0 left-2/3 w-px bg-white/22" />
                  <div className="absolute top-1/3 right-0 left-0 h-px bg-white/22" />
                  <div className="absolute top-2/3 right-0 left-0 h-px bg-white/22" />
                </div>
              )}

              {/* Tap-to-Focus Glass Reticle */}
              {focusRing && (
                <div
                  key={focusRing.key}
                  aria-hidden="true"
                  className="pointer-events-none absolute h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 transition-all duration-300"
                  style={{
                    left: focusRing.x,
                    top: focusRing.y,
                    borderColor: accentHex,
                    boxShadow: '0 0 18px rgba(255,190,120,0.45)',
                  }}
                />
              )}
            </>
          )}

          {/* Top & Bottom Edge Scrims for Legible Glass Controls */}
          {!cameraError && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/62 via-black/26 to-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/78 via-black/38 to-transparent"
              />
            </>
          )}

          {/* Screen Flash / Shutter Blink Overlay */}
          {(screenFlashActive || flashPulse) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-30 transition-opacity duration-150"
              style={{
                backgroundColor: screenFlashActive ? '#FFFFFF' : 'rgba(255,255,255,0.62)',
              }}
            />
          )}

          {/* TOP FLOATING GLASS BAR */}
          <div
            data-camera-hud="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 pt-[max(14px,env(safe-area-inset-top))]"
          >
            <button
              type="button"
              onClick={() => {
                if (captured) setCaptured(null);
                else onClose();
              }}
              aria-label={captured ? 'Discard photo' : 'Close camera'}
              className={`pointer-events-auto jv-focus flex h-11 w-11 items-center justify-center rounded-full ${glassPill}`}
            >
              <X size={20} strokeWidth={2.1} />
            </button>

            {captured ? (
              <div
                className={`pointer-events-auto flex h-9 items-center rounded-full px-4 text-[13px] font-semibold tracking-wide ${glassPill}`}
              >
                Preview
              </div>
            ) : (
              !cameraError && (
                <div
                  className={`pointer-events-auto flex h-10 items-center gap-0.5 rounded-full p-1 ${glassPill}`}
                >
                  <button
                    type="button"
                    onClick={() => setFlashMode((m) => cycleFlashMode(m))}
                    aria-label={`Flash ${flashMode}`}
                    title={`Flash: ${flashMode}`}
                    className="jv-focus flex h-8 items-center gap-1 rounded-full border-0 px-2.5 text-[12px] font-semibold transition-colors"
                    style={{
                      backgroundColor:
                        flashMode === 'on'
                          ? 'rgba(255, 194, 77, 0.28)'
                          : flashMode === 'auto'
                            ? 'rgba(255, 255, 255, 0.16)'
                            : 'transparent',
                      color: flashMode === 'on' ? '#FFD166' : '#FFFFFF',
                    }}
                  >
                    {flashMode === 'off' ? (
                      <ZapOff size={15} strokeWidth={2} />
                    ) : (
                      <Zap size={15} strokeWidth={2.1} />
                    )}
                    <span className="capitalize">{flashMode}</span>
                  </button>

                  <div className="h-4 w-px bg-white/16" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => setGridEnabled((v) => !v)}
                    aria-label={gridEnabled ? 'Hide grid' : 'Show grid'}
                    aria-pressed={gridEnabled}
                    title="Composition grid"
                    className="jv-focus flex h-8 w-8 items-center justify-center rounded-full border-0 transition-colors"
                    style={{
                      backgroundColor: gridEnabled ? 'rgba(255,255,255,0.22)' : 'transparent',
                      color: '#FFFFFF',
                    }}
                  >
                    <Grid3x3 size={15} strokeWidth={2} />
                  </button>
                </div>
              )
            )}

            <div className="flex w-11 items-center justify-end">
              {attachedCount > 0 && (
                <span
                  className={`pointer-events-auto flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-[11.5px] font-bold tabular-nums ${glassPill}`}
                  title={`${attachedCount} of ${MAX_CHAT_IMAGES} photos attached`}
                >
                  {attachedCount}/{MAX_CHAT_IMAGES}
                </span>
              )}
            </div>
          </div>

          {/* BOTTOM FLOATING GLASS DOCK */}
          {!cameraError && (
            <div
              data-camera-hud="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-4 px-5 pb-[max(22px,env(safe-area-inset-bottom))]"
            >
              {captured ? (
                <div className="pointer-events-auto flex w-full max-w-[340px] items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setCaptured(null)}
                    className={`jv-focus flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[14px] font-semibold ${glassPill}`}
                  >
                    <RotateCcw size={16} />
                    <span>Retake</span>
                  </button>
                  <button
                    type="button"
                    data-testid="camera-use-photo"
                    onClick={handleAcceptCaptured}
                    className="jv-press jv-focus flex h-12 flex-1 items-center justify-center gap-2 rounded-full border border-white/20 text-[14px] font-bold text-white shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
                    style={{ backgroundColor: accentHex }}
                  >
                    <Check size={17} strokeWidth={2.5} />
                    <span>Use photo</span>
                  </button>
                </div>
              ) : (
                <>
                  {captureNotice && (
                    <div
                      role="status"
                      className={`pointer-events-auto rounded-full px-3.5 py-1.5 text-[12px] font-medium ${glassPill}`}
                    >
                      {captureNotice}
                    </div>
                  )}

                  {/* Frosted Glass Zoom Selector Pill */}
                  <div
                    role="group"
                    aria-label="Camera zoom"
                    className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassPill}`}
                  >
                    {ZOOM_PRESETS.map((preset) => {
                      const active = zoom === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setZoom(preset)}
                          className="jv-focus h-7 min-w-[38px] rounded-full border-0 px-2 text-[12px] font-semibold tabular-nums transition-all"
                          style={{
                            backgroundColor: active ? 'rgba(255,255,255,0.92)' : 'transparent',
                            color: active ? '#140E0A' : 'rgba(255,255,255,0.88)',
                          }}
                        >
                          {preset}×
                        </button>
                      );
                    })}
                  </div>

                  {/* Primary Shutter Row: [Gallery] [Shutter] [Flip Camera] */}
                  <div className="pointer-events-auto flex w-full max-w-[340px] items-center justify-between px-2">
                    <label
                      htmlFor={photoInputId}
                      data-testid="camera-gallery"
                      aria-label="Choose from gallery"
                      title="Gallery"
                      className={`jv-focus flex h-13 w-13 cursor-pointer items-center justify-center overflow-hidden rounded-full ${glassPill}`}
                    >
                      {lastAttachedThumb ? (
                        <img
                          src={lastAttachedThumb}
                          alt="Last attached photo"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ImageIcon size={21} strokeWidth={1.9} />
                      )}
                    </label>

                    <button
                      type="button"
                      data-testid="camera-shutter"
                      disabled={!streamReady || capturing}
                      onClick={handleShutter}
                      aria-label="Capture photo"
                      className="jv-focus group relative flex h-[78px] w-[78px] items-center justify-center rounded-full border-[3px] border-white/85 bg-white/14 p-1.5 backdrop-blur-xl shadow-[0_12px_34px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.3)] transition-transform duration-150 active:scale-92 disabled:opacity-50"
                    >
                      <span
                        className="h-full w-full rounded-full bg-white shadow-inner transition-transform duration-150 group-active:scale-90"
                        style={{
                          boxShadow: capturing ? `0 0 0 4px ${accentHex}` : undefined,
                        }}
                      />
                    </button>

                    <button
                      type="button"
                      data-testid="camera-flip"
                      onClick={handleToggleFacing}
                      aria-label={`Switch to ${facing === 'environment' ? 'front' : 'rear'} camera`}
                      title="Switch camera"
                      className={`jv-focus flex h-13 w-13 items-center justify-center rounded-full ${glassPill}`}
                    >
                      <SwitchCamera
                        size={22}
                        strokeWidth={1.9}
                        className="transition-transform duration-300 ease-out"
                        style={{ transform: `rotate(${flipSpin * 180}deg)` }}
                      />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
