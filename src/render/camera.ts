// ============================================================
// 轻量 mat4（列主序 Float32Array）与轨道相机
// ============================================================

export type Mat4 = Float32Array;

export function mat4Identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** 透视投影（列主序） */
export function mat4Perspective(fovYRad: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovYRad / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

/** 看向 target 的视图矩阵（up ≈ +Y） */
export function mat4LookAt(eye: Vec3Like, target: Vec3Like, up: Vec3Like = { x: 0, y: 1, z: 0 }): Mat4 {
  let zx = eye.x - target.x, zy = eye.y - target.y, zz = eye.z - target.z;
  let zl = Math.hypot(zx, zy, zz) || 1;
  zx /= zl; zy /= zl; zz /= zl;
  // x = normalize(cross(up, z))
  let xx = up.y * zz - up.z * zy;
  let xy = up.z * zx - up.x * zz;
  let xz = up.x * zy - up.y * zx;
  let xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl; xy /= xl; xz /= xl;
  // y = cross(z, x)
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx; m[3] = 0;
  m[4] = xy; m[5] = yy; m[6] = zy; m[7] = 0;
  m[8] = xz; m[9] = yz; m[10] = zz; m[11] = 0;
  m[12] = -(xx * eye.x + xy * eye.y + xz * eye.z);
  m[13] = -(yx * eye.x + yy * eye.y + yz * eye.z);
  m[14] = -(zx * eye.x + zy * eye.y + zz * eye.z);
  m[15] = 1;
  return m;
}

/** m = a * b（列主序） */
export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export interface Vec3Like { x: number; y: number; z: number }

export interface Projected { x: number; y: number; depth: number; visible: boolean }

/** 轨道相机：围绕 target 球坐标控制 */
export class OrbitCamera {
  target: Vec3Like = { x: 52, y: 0, z: 0 };
  /** 距离 */
  radius = 110;
  /** 方位角（绕 Y；0 = 从 +Z 侧看） */
  azimuth = 0.35;
  /** 极角（从 +Y 向下；π/2 = 水平） */
  polar = 1.18;
  fovDeg = 52;
  near = 0.5;
  far = 4000;
  autoRotate = false;
  /** 每帧自动旋转速度 rad/s */
  autoSpeed = 0.08;

  eye(out?: Vec3Like): Vec3Like {
    const sp = Math.sin(this.polar);
    const cp = Math.cos(this.polar);
    const e = out ?? { x: 0, y: 0, z: 0 };
    e.x = this.target.x + this.radius * sp * Math.sin(this.azimuth);
    e.y = this.target.y + this.radius * cp;
    e.z = this.target.z + this.radius * sp * Math.cos(this.azimuth);
    return e;
  }

  viewMatrix(): Mat4 {
    return mat4LookAt(this.eye(), this.target);
  }

  projectionMatrix(aspect: number): Mat4 {
    return mat4Perspective((this.fovDeg * Math.PI) / 180, aspect, this.near, this.far);
  }

  viewProj(aspect: number): Mat4 {
    return mat4Multiply(this.projectionMatrix(aspect), this.viewMatrix());
  }

  /** 世界坐标 → CSS 像素坐标（Canvas2D 回退渲染用） */
  project(p: Vec3Like, width: number, height: number, vp?: Mat4): Projected {
    const m = vp ?? this.viewProj(width / Math.max(1, height));
    const x = p.x, y = p.y, z = p.z;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.001) return { x: 0, y: 0, depth: -cz, visible: false };
    const nx = cx / cw;
    const ny = cy / cw;
    return {
      x: (nx * 0.5 + 0.5) * width,
      y: (-ny * 0.5 + 0.5) * height,
      depth: cz / cw,
      visible: nx >= -1.4 && nx <= 1.4 && ny >= -1.4 && ny <= 1.4,
    };
  }

  orbit(dxPx: number, dyPx: number, width: number, height: number): void {
    const k = 2 * Math.PI / Math.max(320, Math.min(width, height));
    this.azimuth -= dxPx * k;
    this.polar = clampNum(this.polar - dyPx * k, 0.08, Math.PI - 0.08);
  }

  zoom(factor: number): void {
    this.radius = clampNum(this.radius * factor, 8, 2600);
  }

  pan(dxPx: number, dyPx: number, width: number, height: number): void {
    const e = this.eye();
    // 相机右向量与上向量
    let zx = e.x - this.target.x, zy = e.y - this.target.y, zz = e.z - this.target.z;
    const zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
    let xx = zz * 0 - zy * 0; // cross(up=(0,1,0), z) = (up.y*z.z - up.z*z.y, ...)
    xx = 1 * zz - 0 * zy;
    let xy = 0 * zx - 0 * zz;
    let xz = 0 * zy - 1 * zx;
    const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    // y = cross(z, x)
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    const scale = this.radius * 0.0016;
    this.target.x += (-xx * dxPx + yx * dyPx) * scale;
    this.target.y += (-xy * dxPx + yy * dyPx) * scale;
    this.target.z += (-xz * dxPx + yz * dyPx) * scale;
    void width; void height;
  }

  preset(name: 'side' | 'top' | 'mouth' | 'free' | 'follow', netLength: number, mouthWidth: number): void {
    this.target = { x: netLength * 0.42, y: 0, z: 0 };
    switch (name) {
      case 'side':
        this.azimuth = 0.0; this.polar = 1.42; this.radius = Math.max(125, netLength * 1.02); break;
      case 'top':
        this.azimuth = 0.0; this.polar = 0.10; this.radius = Math.max(100, netLength * 1.0); break;
      case 'mouth':
        this.azimuth = -Math.PI / 2; this.polar = 1.32; this.radius = Math.max(34, mouthWidth * 1.02); break;
      case 'follow':
        this.azimuth = 0.18; this.polar = 1.30; this.radius = Math.max(60, netLength * 0.66); break;
      case 'free':
      default:
        this.azimuth = 0.35; this.polar = 1.18; this.radius = Math.max(135, netLength * 1.08); break;
    }
  }
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 为 canvas 绑定轨道相机交互（指针拖拽 / 滚轮 / 双指缩放 / 右键平移） */
export function attachCameraControls(canvas: HTMLCanvasElement, cam: OrbitCamera): () => void {
  const pointers = new Map<number, { x: number; y: number }>();
  let lastX = 0;
  let lastY = 0;
  let panning = false;
  let pinchDist = 0;

  const onDown = (e: PointerEvent): void => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      lastX = e.clientX; lastY = e.clientY;
      panning = e.button === 2 || e.shiftKey;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onMove = (e: PointerEvent): void => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = canvas.getBoundingClientRect();
    if (pointers.size === 1) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      if (panning) cam.pan(dx, dy, rect.width, rect.height);
      else cam.orbit(dx, dy, rect.width, rect.height);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) cam.zoom(pinchDist / d);
      pinchDist = d;
    }
  };
  const onUp = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) panning = false;
    if (pointers.size === 1) {
      const [p] = [...pointers.values()];
      lastX = p.x; lastY = p.y;
    }
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    cam.zoom(Math.exp(e.deltaY * 0.0011));
  };
  const onCtx = (e: Event): void => e.preventDefault();

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onCtx);
  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onCtx);
  };
}
