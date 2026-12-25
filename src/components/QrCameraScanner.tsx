import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, ClipboardPaste, ImageUp, QrCode, RefreshCw } from 'lucide-react';

interface QrCameraScannerProps {
  onDecoded: (rawText: string, sourceFile?: { name: string; dataUrl: string; mimeType: string }) => void;
  onUnreadable?: (reason: string, sourceFile?: { name: string; dataUrl: string; mimeType: string }) => void;
}

/**
 * Decodes QR code from an image File using HTMLCanvasElement + jsQR.
 */
export async function decodeQrFromImageFile(file: File): Promise<{
  decoded: string | null;
  dataUrl: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.readAsDataURL(file);
  });

  if (!file.type.startsWith('image/')) {
    return { decoded: null, dataUrl };
  }

  const decoded = await new Promise<string | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1800;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const result = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
        resolve(result?.data || null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });

  return { decoded, dataUrl };
}

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({ onDecoded, onUnreadable }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualQrText, setManualQrText] = useState('');
  const [scanningImage, setScanningImage] = useState(false);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('A câmara não está disponível neste dispositivo ou navegador. Utilize o envio de imagem ou cole o texto do QR Code.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
          scanLoop();
        }
      }, 80);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Não foi possível aceder à câmara (${err.message}). Carregue uma fotografia do QR Code.`
          : 'Permissão de câmara recusada. Carregue uma fotografia do QR Code.'
      );
      stopCamera();
    }
  };

  const scanLoop = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
        if (code?.data) {
          const snapshotUrl = canvas.toDataURL('image/jpeg', 0.75);
          stopCamera();
          onDecoded(code.data, {
            name: `qr-captura-${Date.now()}.jpg`,
            dataUrl: snapshotUrl,
            mimeType: 'image/jpeg',
          });
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanLoop);
  };

  const handleImageUpload = async (file: File) => {
    setScanningImage(true);
    setCameraError(null);
    try {
      const { decoded, dataUrl } = await decodeQrFromImageFile(file);
      if (decoded) {
        onDecoded(decoded, { name: file.name, dataUrl, mimeType: file.type || 'image/jpeg' });
      } else {
        const msg = 'Não foi possível ler o QR Code nesta imagem. O documento será mantido em rascunho ou pode usar OCR.';
        setCameraError(msg);
        onUnreadable?.(msg, { name: file.name, dataUrl, mimeType: file.type || 'image/jpeg' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar imagem do QR Code.';
      setCameraError(msg);
      onUnreadable?.(msg);
    } finally {
      setScanningImage(false);
    }
  };

  const handlePasteDecode = () => {
    if (!manualQrText.trim()) return;
    onDecoded(manualQrText.trim());
    setManualQrText('');
  };

  return (
    <div className="space-y-3 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-[#C6A15B]" />
          <div>
            <p className="text-xs font-semibold text-zinc-900 dark:text-white">
              Leitor Oficial QR Code AT (Portaria n.º 195/2020)
            </p>
            <p className="text-[11px] text-zinc-500">
              Leia pela câmara do telemóvel/PC, carregue uma imagem da fatura ou cole a string QR AT.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C6A15B] hover:bg-[#B48E46] text-black text-xs font-semibold cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Abrir Câmara
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" />
              Parar Câmara
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111114] text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer">
            {scanningImage ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ImageUp className="w-3.5 h-3.5" />}
            {scanningImage ? 'A ler QR...' : 'Ler de Imagem'}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageUpload(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {cameraActive && (
        <div className="relative rounded-lg overflow-hidden border-2 border-[#C6A15B] bg-black max-w-md mx-auto">
          <video ref={videoRef} playsInline muted className="w-full h-56 object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="w-40 h-40 border-2 border-[#C6A15B] rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
          <p className="absolute bottom-2 inset-x-0 text-center text-[11px] font-medium text-white bg-black/60 py-1">
            Aponte a câmara para o QR Code da fatura portuguesa
          </p>
        </div>
      )}

      {cameraError && (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
          {cameraError}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={manualQrText}
          onChange={(e) => setManualQrText(e.target.value)}
          placeholder="Ou cole aqui o conteúdo do QR Code AT (ex: A:501234567*B:516999888*C:PT*D:FT*E:N*F:20260410*G:FT 2026/100*H:JJJJ-100*N:56.10*O:300.00*...)"
          className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-[#C6A15B]"
        />
        <button
          type="button"
          onClick={handlePasteDecode}
          disabled={!manualQrText.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111114] text-xs font-semibold hover:border-[#C6A15B] disabled:opacity-40 cursor-pointer"
        >
          <ClipboardPaste className="w-3.5 h-3.5" />
          Interpretar QR AT
        </button>
      </div>
    </div>
  );
};
