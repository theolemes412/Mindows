import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Pause, Play, Square, SwitchCamera, Keyboard, CheckCircle2, AlertCircle } from 'lucide-react';
import { playBeep } from '../lib/api';

interface QrScannerProps {
  onScan: (code: string) => void | Promise<void>;
  continuous?: boolean;
  autoStart?: boolean;
  cooldownMs?: number;
  accent?: 'blue' | 'orange' | 'emerald';
  title?: string;
  onClose?: () => void;
}

export function QrScanner({
  onScan,
  continuous = true,
  autoStart = false,
  cooldownMs = 1000,
  accent = 'blue',
  title = 'Leitor de QR Code',
  onClose,
}: QrScannerProps) {
  const uniqueId = useId().replace(/:/g, '');
  const elementId = `qr-reader-${uniqueId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastReadRef = useRef<{ code: string; ts: number }>({ code: '', ts: 0 });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'starting' | 'running' | 'paused' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastFlash, setLastFlash] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  const accentClasses =
    accent === 'orange'
      ? 'bg-orange-600 hover:bg-orange-700 text-white'
      : accent === 'emerald'
      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
      : 'bg-blue-600 hover:bg-blue-700 text-white';

  async function stopScanner() {
    const inst = scannerRef.current;
    if (inst) {
      try {
        const state = inst.getState();
        if (state === 2 || state === 3) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setStatus('idle');
  }

  async function startScanner(cameraIdOverride?: string) {
    setErrorMsg('');
    setStatus('starting');
    try {
      await stopScanner();

      const devices = await Html5Qrcode.getCameras();
      if (!devices || devices.length === 0) {
        setStatus('error');
        setErrorMsg('Nenhuma câmera detectada neste dispositivo. Utilize a digitação manual abaixo.');
        return;
      }

      setCameras(devices.map((d) => ({ id: d.id, label: d.label || `Câmera ${d.id.slice(0, 6)}` })));

      // Prefer rear camera when none selected yet
      let targetId = cameraIdOverride || selectedCameraId;
      if (!targetId) {
        const rear = devices.find((d) => /back|rear|traseira|environment/i.test(d.label));
        targetId = rear ? rear.id : devices[0].id;
        setSelectedCameraId(targetId);
      }

      const inst = new Html5Qrcode(elementId);
      scannerRef.current = inst;

      await inst.start(
        targetId,
        {
          fps: 12,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.333,
        },
        async (decodedText) => {
          const clean = decodedText.trim();
          const now = Date.now();
          if (
            lastReadRef.current.code === clean &&
            now - lastReadRef.current.ts < cooldownMs
          ) {
            return;
          }
          lastReadRef.current = { code: clean, ts: now };
          playBeep('success');
          setLastFlash(clean);
          setTimeout(() => setLastFlash(null), 1600);

          await onScanRef.current(clean);

          if (!continuous) {
            await stopScanner();
          }
        },
        () => {
          // Ignore frame-by-frame decode misses
        }
      );

      setStatus('running');
    } catch (err: any) {
      setStatus('error');
      const msg = String(err?.message || err || '');
      if (/Permission|NotAllowed/i.test(msg)) {
        setErrorMsg(
          'Permissão da câmera negada. Autorize o acesso à câmera no navegador (requer HTTPS) ou digite o código manualmente.'
        );
      } else {
        setErrorMsg(msg || 'Não foi possível iniciar a câmera. Use a entrada manual.');
      }
    }
  }

  function togglePause() {
    const inst = scannerRef.current;
    if (!inst) return;
    if (status === 'running') {
      inst.pause(true);
      setStatus('paused');
    } else if (status === 'paused') {
      inst.resume();
      setStatus('running');
    }
  }

  async function handleCameraChange(newId: string) {
    setSelectedCameraId(newId);
    if (status === 'running' || status === 'paused') {
      await startScanner(newId);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) return;
    playBeep('success');
    setLastFlash(code);
    setTimeout(() => setLastFlash(null), 1200);
    await onScanRef.current(code);
    setManualCode('');
  }

  useEffect(() => {
    if (autoStart) {
      startScanner();
    }
    return () => {
      stopScanner();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="w-4 h-4 text-slate-600 dark:text-slate-300" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          {continuous && status === 'running' && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              · Leitura contínua ativa
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {status === 'idle' || status === 'error' ? (
            <button
              type="button"
              onClick={() => startScanner()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${accentClasses}`}
            >
              <Camera className="w-3.5 h-3.5" />
              Ativar Câmera
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={togglePause}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {status === 'paused' ? (
                  <>
                    <Play className="w-3.5 h-3.5" /> Retomar
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5" /> Pausar
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  stopScanner();
                  if (onClose) onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5" /> Encerrar
              </button>
            </>
          )}
        </div>
      </div>

      {cameras.length > 1 && (
        <div className="flex items-center gap-2 text-xs">
          <SwitchCamera className="w-4 h-4 text-slate-500 shrink-0" />
          <select
            value={selectedCameraId}
            onChange={(e) => handleCameraChange(e.target.value)}
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
          >
            {cameras.map((cam) => (
              <option key={cam.id} value={cam.id}>
                {cam.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="relative overflow-hidden rounded-lg bg-slate-950 border border-slate-800 min-h-[190px] flex items-center justify-center">
        <div id={elementId} className="w-full" />

        {status === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-slate-400">
            <Camera className="w-8 h-8 mb-2 opacity-60" />
            <p className="text-xs max-w-xs">
              Clique em <strong>Ativar Câmera</strong> para ler QR Codes pela webcam ou câmera traseira do celular.
            </p>
          </div>
        )}

        {status === 'starting' && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 text-white text-xs">
            Iniciando câmera...
          </div>
        )}

        {status === 'paused' && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 text-amber-300 text-xs font-semibold">
            Leitura pausada — clique em Retomar para continuar
          </div>
        )}

        {lastFlash && (
          <div className="absolute top-2.5 inset-x-2.5 flex items-center gap-2 bg-emerald-600/95 text-white px-3 py-2 rounded-lg text-xs font-medium shadow-md">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate font-mono">QR lido: {lastFlash}</span>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleManualSubmit} className="flex items-center gap-2 pt-1">
        <div className="relative flex-1">
          <Keyboard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Ou digite o código QR manualmente e pressione Enter..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <button
          type="submit"
          className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white transition-colors whitespace-nowrap shrink-0"
        >
          Buscar
        </button>
      </form>
    </div>
  );
}
