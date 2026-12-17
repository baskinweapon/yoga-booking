import type { WebGLRenderer } from 'three';

export type Quality = 'lite' | 'high';

// Явный выбор доступен только в локальной песочнице.
export function preset(): Quality | null {
  if (!import.meta.env.DEV || !location.pathname.endsWith('/yogi-sandbox.html')) return null;
  const q = new URLSearchParams(location.search).get('quality');
  return q === 'high' || q === 'lite' ? q : null;
}

export function candidate(renderer: WebGLRenderer) {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return (
    renderer.capabilities.precision === 'highp' &&
    renderer.capabilities.maxTextureSize >= 8192 &&
    (navigator.hardwareConcurrency || 4) >= 6 &&
    (ram === undefined || ram > 4) &&
    !/swiftshader|llvmpipe|software|adreno\D*[45]\d\d|mali-g[35]\d/i.test(gpu)
  );
}

// Не считаем компиляцию, скрытую вкладку и первый кадр после паузы.
// После отката не пробуем снова до закрытия сцены.
export class FrameBudget {
  private last = 0;
  private warmup = 700;
  private elapsed = 0;
  private frames = 0;
  private slow = 0;

  sample(now: number) {
    const dt = now - this.last;
    this.last = now;
    if (dt <= 0 || dt > 1000 || document.hidden) return;
    if (this.warmup > 0) {
      this.warmup -= dt;
      return;
    }
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < 1150) return;
    const fps = (this.frames * 1000) / this.elapsed;
    this.frames = this.elapsed = 0;
    this.slow = fps < 46 ? this.slow + 1 : 0;
    return { fast: fps >= 54, overloaded: fps < 28 || this.slow >= 2 };
  }
}
