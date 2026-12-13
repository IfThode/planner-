'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, SwitchCamera, X } from 'lucide-react';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (file: File) => void | Promise<void>;
  title?: string;
  confirmLabel?: string;
}

function describeCameraError(err: unknown): string {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'Camera capture requires a modern browser on HTTPS or localhost. You can still upload a photo from your device.';
  }
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was blocked. Allow camera access in your browser site settings and click Try Again, or use file upload instead.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device. Connect a webcam or choose a photo from your device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera is busy in another application or browser tab. Close the other camera stream and click Try Again.';
    case 'OverconstrainedError':
      return 'Requested camera mode is unavailable. Try switching cameras or Retry.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Unable to access your camera. You can retry or upload an image file instead.';
  }
}

export function CameraCaptureModal({
  isOpen,
  onClose,
  onCapture,
  title = 'Take Photo with Camera',
  confirmLabel = 'Use Photo',
}: CameraCaptureModalProps) {
  if (!isOpen) return null;
  return (
    <CameraCaptureDialog
      onClose={onClose}
      onCapture={onCapture}
      title={title}
      confirmLabel={confirmLabel}
    />
  );
}

function CameraCaptureDialog({
  onClose,
  onCapture,
  title,
  confirmLabel,
}: Omit<CameraCaptureModalProps, 'isOpen'>) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedBlobRef = useRef<Blob | null>(null);
  const capturedUrlRef = useRef<string | null>(null);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [isStarting, setIsStarting] = useState(true);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string>('');
  const [retryCounter, setRetryCounter] = useState(0);

  const stopMediaTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup failures on closing tabs
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearCapturedPreview = useCallback(() => {
    if (capturedUrlRef.current && capturedUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(capturedUrlRef.current);
    }
    capturedUrlRef.current = null;
    capturedBlobRef.current = null;
    setCapturedUrl(null);
  }, []);

  const handleClose = useCallback(() => {
    stopMediaTracks();
    clearCapturedPreview();
    setIsVideoReady(false);
    setError('');
    setIsConfirming(false);
    onClose();
  }, [clearCapturedPreview, onClose, stopMediaTracks]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  useEffect(() => {
    return () => {
      stopMediaTracks();
      if (capturedUrlRef.current && capturedUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(capturedUrlRef.current);
        capturedUrlRef.current = null;
      }
    };
  }, [stopMediaTracks]);

  useEffect(() => {
    if (capturedUrl) return;

    let cancelled = false;
    stopMediaTracks();

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        await Promise.resolve();
        if (!cancelled) {
          setError(describeCameraError(new Error('Camera API unavailable')));
          setIsStarting(false);
        }
        return;
      }

      try {
        let stream: MediaStream;
        try {
          const videoConstraints: MediaTrackConstraints = selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } };
          stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
        } catch (constraintErr) {
          const errName =
            constraintErr && typeof constraintErr === 'object' && 'name' in constraintErr
              ? String((constraintErr as { name?: unknown }).name)
              : '';
          if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw constraintErr;
          }
        }

        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // AutoPlay handled via metadata load when muted/playsInline
          }
          if (!cancelled && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
            setIsVideoReady(true);
          }
        }

        if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
          try {
            const allDevices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = allDevices.filter(d => d.kind === 'videoinput');
            if (!cancelled) {
              setDevices(videoInputs);
              const activeTrack = stream.getVideoTracks()[0];
              const activeId = activeTrack?.getSettings?.().deviceId;
              if (activeId && !selectedDeviceId) {
                setSelectedDeviceId(activeId);
              }
            }
          } catch {
            // Device enumeration optional
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(describeCameraError(err));
        }
      } finally {
        if (!cancelled) {
          setIsStarting(false);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopMediaTracks();
    };
  }, [capturedUrl, facingMode, retryCounter, selectedDeviceId, stopMediaTracks]);

  const handleSwitchCamera = () => {
    setError('');
    setIsVideoReady(false);
    setIsStarting(true);
    if (devices.length > 1) {
      const currentIdx = devices.findIndex(d => d.deviceId === selectedDeviceId);
      const nextDevice = devices[(currentIdx + 1) % devices.length];
      setSelectedDeviceId(nextDevice.deviceId);
    } else {
      setSelectedDeviceId('');
      setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'));
    }
  };

  const handleSelectDevice = (deviceId: string) => {
    setError('');
    setIsVideoReady(false);
    setIsStarting(true);
    setSelectedDeviceId(deviceId);
  };

  const handleRetry = () => {
    setError('');
    setIsVideoReady(false);
    setIsStarting(true);
    setRetryCounter(c => c + 1);
  };

  const handleTakePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('Camera preview is still warming up. Please wait a moment and try again.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('Could not capture image frame from webcam.');
      return;
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      blob => {
        if (!blob) {
          setError('Failed to encode captured photo.');
          return;
        }
        capturedBlobRef.current = blob;
        const previewUrl = URL.createObjectURL(blob);
        capturedUrlRef.current = previewUrl;
        setCapturedUrl(previewUrl);
        setIsVideoReady(false);
        stopMediaTracks();
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRetake = () => {
    clearCapturedPreview();
    setError('');
    setIsVideoReady(false);
    setIsStarting(true);
    setRetryCounter(c => c + 1);
  };

  const handleConfirm = async () => {
    const blob = capturedBlobRef.current;
    if (!blob || isConfirming) return;

    setIsConfirming(true);
    setError('');
    try {
      const file = new File([blob], `camera-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
      await onCapture(file);
      handleClose();
    } catch (captureErr) {
      setError(captureErr instanceof Error ? captureErr.message : 'Could not attach captured photo.');
      setIsConfirming(false);
    }
  };

  const activeDeviceIndex = devices.findIndex(d => d.deviceId === selectedDeviceId);
  const activeDeviceLabel =
    activeDeviceIndex >= 0 && devices[activeDeviceIndex]?.label
      ? devices[activeDeviceIndex].label
      : facingMode === 'user'
      ? 'Front Camera'
      : 'Rear / Default Camera';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="v-modal-backdrop"
      onClick={handleClose}
      style={{ zIndex: 1000 }}
    >
      <div
        className="v-modal-dialog"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 540,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            padding: 'var(--space-4) var(--space-6)',
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <Camera size={20} color="var(--accent)" aria-hidden="true" />
            <div>
              <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>{activeDeviceLabel}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="v-circle-btn"
            aria-label="Close camera"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Camera / Capture Stage */}
        <div style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div
            className="sage-media-frame"
            style={{
              position: 'relative',
              width: '100%',
              aspectRatio: '4 / 3',
              maxHeight: '56dvh',
              background: 'var(--surface-2)',
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {capturedUrl ? (
              <img
                src={capturedUrl}
                alt="Captured webcam preview"
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            ) : error ? (
              <div style={{ padding: 'var(--space-6)', textAlign: 'center', maxWidth: 380 }}>
                <Camera size={28} color="var(--danger)" style={{ margin: '0 auto var(--space-3)' }} aria-hidden="true" />
                <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-2)' }}>
                  Camera Unavailable
                </div>
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                  {error}
                </p>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={() => setIsVideoReady(true)}
                  onCanPlay={() => setIsVideoReady(true)}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
                {(isStarting || !isVideoReady) && (
                  <div
                    className="ui-skeleton"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-secondary)',
                      fontSize: 'var(--text-sm)',
                      fontWeight: 500,
                    }}
                  >
                    Starting camera preview…
                  </div>
                )}
              </>
            )}
          </div>

          {devices.length > 1 && !capturedUrl && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
                fontSize: 'var(--text-sm)',
                color: 'var(--text-secondary)',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontWeight: 500 }}>Camera:</span>
              <select
                value={selectedDeviceId}
                onChange={e => handleSelectDevice(e.target.value)}
                className="v-input"
                style={{ flex: 1 }}
                aria-label="Choose camera device"
              >
                {devices.map((device, index) => (
                  <option key={device.deviceId || index} value={device.deviceId}>
                    {device.label || `Camera ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Footer Controls */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            padding: 'var(--space-4) var(--space-6)',
            background: 'var(--surface-2)',
            borderTop: '1px solid var(--border)',
          }}
        >
          {capturedUrl ? (
            <>
              <button
                type="button"
                onClick={handleRetake}
                disabled={isConfirming}
                className="v-pill-btn"
              >
                <RotateCcw size={15} aria-hidden="true" />
                <span>Retake</span>
              </button>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isConfirming}
                  className="v-pill-btn"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirm()}
                  disabled={isConfirming}
                  className="v-pill-btn v-pill-btn-primary"
                >
                  <Check size={15} aria-hidden="true" />
                  <span>{isConfirming ? 'Saving…' : confirmLabel}</span>
                </button>
              </div>
            </>
          ) : error ? (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="v-pill-btn"
              >
                Close &amp; Upload File
              </button>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="v-pill-btn"
                >
                  <SwitchCamera size={15} aria-hidden="true" />
                  <span>Switch Camera</span>
                </button>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="v-pill-btn v-pill-btn-primary"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Try Again</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleSwitchCamera}
                disabled={isStarting}
                className="v-pill-btn"
                title="Switch between front and rear cameras"
              >
                <SwitchCamera size={15} aria-hidden="true" />
                <span>Switch Camera</span>
              </button>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  onClick={handleClose}
                  className="v-pill-btn"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleTakePhoto}
                  disabled={isStarting || !isVideoReady}
                  className="v-pill-btn v-pill-btn-primary"
                >
                  <Camera size={16} aria-hidden="true" />
                  <span>Take Photo</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}