// 渲染器工厂：优先 WebGPU，不可用或初始化失败时回退 Canvas2D。
import { WebGpuRenderer } from './webgpu';
import { Canvas2dRenderer } from './canvas2d';

export type AnyRenderer = WebGpuRenderer | Canvas2dRenderer;

export async function createRenderer(canvas: HTMLCanvasElement): Promise<AnyRenderer> {
  const gpu = new WebGpuRenderer();
  if (await gpu.init(canvas)) {
    return gpu;
  }
  const c2 = new Canvas2dRenderer();
  if (await c2.init(canvas)) {
    return c2;
  }
  throw new Error('当前浏览器既不支持 WebGPU 也不支持 Canvas2D');
}

export function rendererBackend(r: AnyRenderer | null): string {
  return r ? r.backend : 'none';
}
