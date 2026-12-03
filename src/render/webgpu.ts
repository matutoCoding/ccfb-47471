// ============================================================
// WebGPU 线网渲染器：
//  - 每帧把 12 万+ 约束边烘焙为 line-list 顶点（位置 + 边颜色）；
//  - 张力/面板/深度三种着色在 CPU 侧计算（与 Canvas2D 回退一致）；
//  - 透视相机矩阵 + 距离雾（WGSL）；深度纹理 + 深度测试；
//  - 附带海床网格与网板线框盒。
// ============================================================
import type { BuiltGear } from '../net/gearBuilder';
import { OrbitCamera } from './camera';
import { writeEdgeColor } from './colors';
import type { ColorMode } from '../core/types';

export interface RenderScene {
  gear: BuiltGear;
  pos: Float32Array;
  tension: Float32Array;
  tensionRef: number;
  colorMode: ColorMode;
  cam: OrbitCamera;
  time: number;
}

const MAX_SEGMENTS = 140000; // 最大网具约束 133116 + 网格/网板余量
const FLOATS_PER_VERTEX = 6; // xyz + rgb
const VERT_FLOATS = MAX_SEGMENTS * 2 * FLOATS_PER_VERTEX;

const WGSL = /* wgsl */ `
struct Uniforms {
  viewProj: mat4x4<f32>,
  camPos: vec4<f32>,
  fogColor: vec4<f32>,
  fogParams: vec4<f32>, // x: near, y: far
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) color: vec3<f32>,
  @location(1) viewDepth: f32,
};

@vertex
fn vs_main(@location(0) p: vec3<f32>, @location(1) c: vec3<f32>) -> VSOut {
  var o: VSOut;
  o.clip = u.viewProj * vec4<f32>(p, 1.0);
  o.color = c;
  o.viewDepth = distance(p, u.camPos.xyz);
  return o;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let t = clamp((in.viewDepth - u.fogParams.x) / (u.fogParams.y - u.fogParams.x), 0.0, 1.0);
  let fogT = t * t;
  let col = mix(in.color, u.fogColor.rgb, fogT);
  return vec4<f32>(col, 1.0);
}
`;

export class WebGpuRenderer {
  readonly backend = 'webgpu' as const;
  private canvas: HTMLCanvasElement | null = null;
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private format: GPUTextureFormat = 'bgra8unorm';
  private pipeline: GPURenderPipeline | null = null;
  private uniformBuffer: GPUBuffer | null = null;
  private bindGroup: GPUBindGroup | null = null;
  private vertexBuffer: GPUBuffer | null = null;
  private depthTexture: GPUTexture | null = null;
  private depthView: GPUTextureView | null = null;
  private vdata = new Float32Array(VERT_FLOATS);
  private scratch = new Float32Array(3);
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private resizeObs: ResizeObserver | null = null;
  lost = false;

  async init(canvas: HTMLCanvasElement): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) return false;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) {
        console.warn('[WebGPU] 无可用 adapter');
        return false;
      }
      const device = await adapter.requestDevice();
      this.device = device;
      device.lost.then((info) => {
        console.warn('[WebGPU] device lost:', info.message);
        this.lost = true;
      });
      const ctx = canvas.getContext('webgpu');
      if (!ctx) return false;
      this.canvas = canvas;
      this.context = ctx;
      this.format = navigator.gpu.getPreferredCanvasFormat();
      ctx.configure({ device, format: this.format, alphaMode: 'opaque' });

      const shader = device.createShaderModule({ code: WGSL });
      const bgl = device.createBindGroupLayout({
        entries: [{
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        }],
      });
      const pl = device.createPipelineLayout({ bindGroupLayouts: [bgl] });
      this.pipeline = device.createRenderPipeline({
        layout: pl,
        vertex: {
          module: shader,
          entryPoint: 'vs_main',
          buffers: [{
            arrayStride: 24,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
            ],
          }],
        },
        fragment: { module: shader, entryPoint: 'fs_main', targets: [{ format: this.format }] },
        primitive: { topology: 'line-list' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
      });

      this.uniformBuffer = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.bindGroup = device.createBindGroup({
        layout: bgl,
        entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
      });
      this.vertexBuffer = device.createBuffer({
        size: VERT_FLOATS * 4,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });

      this.resize();
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(canvas);
      return true;
    } catch (err) {
      console.warn('[WebGPU] 初始化失败，回退 Canvas2D：', err);
      return false;
    }
  }

  resize(): void {
    if (!this.canvas || !this.device) return;
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
    this.dpr = Math.min(1.6, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.cssW * this.dpr));
    const h = Math.max(1, Math.round(this.cssH * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.depthTexture?.destroy();
    this.depthTexture = this.device.createTexture({
      size: [w, h, 1],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.depthView = this.depthTexture.createView();
  }

  /** 填充一帧顶点，返回顶点数 */
  private buildVertices(scene: RenderScene): number {
    const { gear: g, pos, tension, colorMode, tensionRef, cam } = scene;
    const v = this.vdata;
    let vi = 0; // 以 float 计的写位置
    let seg = 0;
    const pushVertex = (x: number, y: number, z: number, r: number, gg: number, b: number): void => {
      v[vi++] = x; v[vi++] = y; v[vi++] = z;
      v[vi++] = r; v[vi++] = gg; v[vi++] = b;
    };
    const pushEdge = (a: number, b: number, r: number, gg: number, bb: number): void => {
      if (seg >= MAX_SEGMENTS) return;
      const a3 = a * 3, b3 = b * 3;
      pushVertex(pos[a3], pos[a3 + 1], pos[a3 + 2], r, gg, bb);
      pushVertex(pos[b3], pos[b3 + 1], pos[b3 + 2], r, gg, bb);
      seg++;
    };

    // 网衣/纲绳/桥链/曳纲边
    const sc = this.scratch;
    for (let e = 0; e < g.springCount; e++) {
      const a = g.springA[e];
      const b = g.springB[e];
      const a3 = a * 3, b3 = b * 3;
      const yAvg = (pos[a3 + 1] + pos[b3 + 1]) * 0.5;
      // 曳纲/桥链用更亮的索具色，避免被张力色淹没
      const kind = g.springKind[e];
      if (kind === 4 || kind === 3) {
        if (kind === 4) pushEdge(a, b, 0.72, 0.82, 0.95);
        else pushEdge(a, b, 0.95, 0.78, 0.45);
      } else {
        writeEdgeColor(sc, 0, colorMode, g.springRole[e], tension[e], tensionRef, yAvg);
        pushEdge(a, b, sc[0], sc[1], sc[2]);
      }
    }

    // 海床网格（局部坐标 y = seabedY）
    const sy = g.seabedY;
    const x0 = -60, x1 = g.gear.netLengthM + 60;
    const z0 = -90, z1 = 90;
    const gridCol = [0.07, 0.24, 0.40];
    for (let z = z0; z <= z1; z += 10) pushEdgeIdx(x0, sy, z, x1, sy, z, gridCol);
    for (let x = x0; x <= x1; x += 10) pushEdgeIdx(x, sy, z0, x, sy, z1, gridCol);

    // 网板线框盒
    const boardBox = (pIdx: number, color: number[]): void => {
      const px = pos[pIdx * 3], py = pos[pIdx * 3 + 1], pz = pos[pIdx * 3 + 2];
      const s = Math.sqrt(g.board.areaM2);
      const hx = s * 0.62; // 弦向半长（X）
      const hy = s * 0.52; // 半高（Y）
      const hz = 0.12;    // 半厚（Z）
      const C = [
        [px - hx, py - hy, pz - hz], [px + hx, py - hy, pz - hz],
        [px + hx, py + hy, pz - hz], [px - hx, py + hy, pz - hz],
        [px - hx, py - hy, pz + hz], [px + hx, py - hy, pz + hz],
        [px + hx, py + hy, pz + hz], [px - hx, py + hy, pz + hz],
      ];
      const edges: Array<[number, number]> = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      for (const [i, j] of edges) {
        if (seg >= MAX_SEGMENTS) return;
        const A = C[i], B = C[j];
        pushVertex(A[0], A[1], A[2], color[0], color[1], color[2]);
        pushVertex(B[0], B[1], B[2], color[0], color[1], color[2]);
        seg++;
      }
    };
    boardBox(g.boardR, [1.0, 0.62, 0.25]);
    boardBox(g.boardL, [1.0, 0.62, 0.25]);

    function pushEdgeIdx(ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: number[]): void {
      if (seg >= MAX_SEGMENTS) return;
      pushVertex(ax, ay, az, c[0], c[1], c[2]);
      pushVertex(bx, by, bz, c[0], c[1], c[2]);
      seg++;
    }
    return seg * 2; // 顶点数
  }

  render(scene: RenderScene): void {
    const device = this.device;
    const ctx = this.context;
    const pipeline = this.pipeline;
    if (!device || !ctx || !pipeline || !this.uniformBuffer || !this.bindGroup || !this.vertexBuffer || !this.depthView) return;

    const aspect = this.cssW / this.cssH;
    const vp = scene.cam.viewProj(aspect);
    const eye = scene.cam.eye();
    const ub = new ArrayBuffer(256);
    const uf32 = new Float32Array(ub);
    uf32.set(vp, 0);
    uf32[16] = eye.x; uf32[17] = eye.y; uf32[18] = eye.z; uf32[19] = 1;
    uf32[20] = 0.020; uf32[21] = 0.105; uf32[22] = 0.205; uf32[23] = 1; // 雾色 #051b34
    uf32[24] = 90; uf32[25] = 460; uf32[26] = 0; uf32[27] = 0;
    device.queue.writeBuffer(this.uniformBuffer, 0, ub);

    const vertexCount = this.buildVertices(scene);
    const usedFloats = vertexCount * FLOATS_PER_VERTEX;
    device.queue.writeBuffer(this.vertexBuffer, 0, this.vdata.subarray(0, usedFloats));

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: ctx.getCurrentTexture().createView(),
        clearValue: { r: 0.016, g: 0.075, b: 0.153, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(0, this.vertexBuffer);
    pass.draw(vertexCount);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    this.resizeObs?.disconnect();
    this.depthTexture?.destroy();
    this.vertexBuffer?.destroy();
    this.uniformBuffer?.destroy();
    this.device?.destroy();
  }
}
