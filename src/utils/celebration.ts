/**
 * Celebration FX Utility: canvas-confetti animation & Web Audio Harmonic Fanfare
 * Dynamically loads canvas-confetti on demand so initial page load stays lean.
 */
type ConfettiFn = (options?: Record<string, any>) => Promise<null> | null;
let confettiLoaderPromise: Promise<ConfettiFn | null> | null = null;

function loadConfetti(): Promise<ConfettiFn | null> {
  if (!confettiLoaderPromise) {
    confettiLoaderPromise = import('canvas-confetti')
      .then((mod) => (mod?.default || mod) as ConfettiFn)
      .catch(() => null);
  }
  return confettiLoaderPromise;
}

export const CELEBRATION_COLORS = [
  '#10B981', // Emerald
  '#34D399', // Mint
  '#F59E0B', // Amber
  '#FBBF24', // Gold
  '#6366F1', // Indigo
  '#818CF8', // Soft Violet
  '#EC4899', // Pink
  '#06B6D4', // Cyan
  '#FFFFFF', // White Spark
];

/**
 * Standard confetti celebration burst using canvas-confetti
 */
export function triggerConfetti(particleCount: number = 140, durationMs: number = 3200): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  void loadConfetti().then((confetti) => {
    if (!confetti) {
      fallbackConfetti(particleCount, durationMs);
      return;
    }
    try {
      confetti({
        particleCount,
        spread: 75,
        origin: { y: 0.6 },
        colors: CELEBRATION_COLORS,
        disableForReducedMotion: true,
        ticks: Math.max(200, Math.round(durationMs / 16)),
      });
    } catch (err) {
      console.warn('canvas-confetti failed, falling back:', err);
      fallbackConfetti(particleCount, durationMs);
    }
  });
}

/**
 * Targeted habit milestone celebration using canvas-confetti:
 * Tailors fireworks density & multi-cannon bursts to 7, 15, or 30 days!
 */
export function fireHabitTargetConfetti(targetDays: number): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  void loadConfetti().then((confetti) => {
    if (!confetti) {
      fallbackConfetti(100);
      return;
    }
    try {
      // 1. Initial Center Burst
      confetti({
        particleCount: targetDays >= 30 ? 160 : targetDays >= 15 ? 120 : 90,
        spread: targetDays >= 30 ? 95 : targetDays >= 15 ? 80 : 65,
        origin: { y: 0.6 },
        colors: CELEBRATION_COLORS,
        disableForReducedMotion: true,
        ticks: 300,
      });

      // 2. Multi-stage cannon effect for 15 & 30 days
      if (targetDays >= 15) {
        setTimeout(() => {
          try {
            confetti({
              particleCount: 50,
              angle: 60,
              spread: 55,
              origin: { x: 0.05, y: 0.65 },
              colors: ['#F59E0B', '#FBBF24', '#10B981'],
              disableForReducedMotion: true,
            });
            confetti({
              particleCount: 50,
              angle: 120,
              spread: 55,
              origin: { x: 0.95, y: 0.65 },
              colors: ['#6366F1', '#EC4899', '#34D399'],
              disableForReducedMotion: true,
            });
          } catch {}
        }, 200);
      }

      // 3. Golden stardust finale for 30-day ultimate master habit
      if (targetDays >= 30) {
        setTimeout(() => {
          try {
            confetti({
              particleCount: 80,
              spread: 100,
              origin: { y: 0.4 },
              shapes: ['circle', 'square'],
              colors: ['#FFD700', '#FFA500', '#10B981', '#8B5CF6'],
              disableForReducedMotion: true,
            });
          } catch {}
        }, 450);
      }
    } catch {
      triggerConfetti(100);
    }
  });
}

// Fallback HTML5 canvas implementation if canvas-confetti is unavailable
interface FallbackParticle {
  x: number;
  y: number;
  size: number;
  color: string;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  shape: 'rect' | 'circle' | 'star';
  opacity: number;
}

let activeCanvas: HTMLCanvasElement | null = null;
let animationFrameId: number | null = null;

function fallbackConfetti(particleCount: number = 100, durationMs: number = 2500): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  if (activeCanvas && activeCanvas.parentNode) {
    activeCanvas.parentNode.removeChild(activeCanvas);
    activeCanvas = null;
  }

  const canvas = document.createElement('canvas');
  canvas.id = 'celebration-confetti-canvas';
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '9999';
  document.body.appendChild(canvas);
  activeCanvas = canvas;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const particles: FallbackParticle[] = [];
  const startX = canvas.width / 2;
  const startY = canvas.height * 0.45;

  for (let i = 0; i < particleCount; i++) {
    const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.8;
    const speed = 4 + Math.random() * 10;
    particles.push({
      x: startX,
      y: startY,
      size: 5 + Math.random() * 6,
      color: CELEBRATION_COLORS[Math.floor(Math.random() * CELEBRATION_COLORS.length)],
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 4,
      rotation: Math.random() * 360,
      vRot: (Math.random() - 0.5) * 10,
      shape: 'rect',
      opacity: 1,
    });
  }

  const startTime = Date.now();
  function frame() {
    if (!ctx || !canvas) return;
    const elapsed = Date.now() - startTime;
    const progress = elapsed / durationMs;
    if (progress >= 1) {
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      activeCanvas = null;
      animationFrameId = null;
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22;
      p.vx *= 0.985;
      p.rotation += p.vRot;
      p.opacity = Math.max(0, 1 - progress);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rotation * Math.PI) / 180);
      ctx.globalAlpha = p.opacity;
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
      ctx.restore();
    }
    animationFrameId = requestAnimationFrame(frame);
  }
  animationFrameId = requestAnimationFrame(frame);
}

/**
 * Triumphant Web Audio Chime Fanfare:
 * Ascending major chord (C5 -> E5 -> G5 -> C6) with warm shimmer decay.
 */
export function playCelebrationFanfare(): void {
  if (typeof window === 'undefined') return;

  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const notes = [
      { freq: 523.25, time: 0.0, dur: 0.45 }, // C5
      { freq: 659.25, time: 0.12, dur: 0.45 }, // E5
      { freq: 783.99, time: 0.24, dur: 0.55 }, // G5
      { freq: 1046.5, time: 0.38, dur: 1.1 }, // C6 (Finale)
    ];

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.35, ctx.currentTime);
    masterGain.connect(ctx.destination);

    notes.forEach(({ freq, time, dur }) => {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + time);

      const noteStart = ctx.currentTime + time;
      noteGain.gain.setValueAtTime(0.001, noteStart);
      noteGain.gain.exponentialRampToValueAtTime(0.6, noteStart + 0.03);
      noteGain.gain.exponentialRampToValueAtTime(0.001, noteStart + dur);

      osc.connect(noteGain);
      noteGain.connect(masterGain);

      osc.start(noteStart);
      osc.stop(noteStart + dur + 0.05);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2200);
  } catch {
    // Graceful fallback if AudioContext is blocked
  }
}
