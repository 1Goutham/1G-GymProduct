/* One mesh, 1,240 instances. Each is a parametric rounded solid with an optional
 * lean, so any object in the film can become any other. */
import * as THREE from "three";

export const N = 1240;
export const STRIDE = 19; // pos3 quat4 size3 R e rgb3 emissive rough metal shear

function solid(kt = 6, kp = 3) {
  const corner = [], ang = [], idx = [];
  const cols = 4 * (kt + 1);
  const sg = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const rings = [];
  rings.push({ phi: Math.PI / 2, sy: 1, c: 1 });
  for (let k = kp; k >= 0; k--) rings.push({ phi: (k / kp) * Math.PI / 2, sy: 1, c: 0 });
  for (let k = 0; k <= kp; k++) rings.push({ phi: (-k / kp) * Math.PI / 2, sy: -1, c: 0 });
  rings.push({ phi: -Math.PI / 2, sy: -1, c: 1 });
  for (const r of rings)
    for (let q = 0; q < 4; q++)
      for (let j = 0; j <= kt; j++) {
        corner.push(sg[q][0], r.sy, sg[q][1]);
        ang.push((q + j / kt) * Math.PI / 2, r.phi, r.c);
      }
  for (let r = 0; r < rings.length - 1; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c, b = r * cols + ((c + 1) % cols), d = a + cols, e = b + cols;
      idx.push(a, b, d, b, e, d);
    }
  return { corner, ang, idx };
}

const HEAD = /* glsl */ `
attribute vec3 aAng; attribute vec3 iPos; attribute vec4 iQuat; attribute vec3 iSize; attribute vec2 iRE; attribute float iShear;
vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void unit(out vec3 P, out vec3 Nn){
  vec3 h = iSize*0.5; float R = min(iRE.x, min(h.x,h.z)); float e = min(iRE.y, min(R,h.y));
  vec2 d = vec2(cos(aAng.x), sin(aAng.x)); float cp = cos(aAng.y), sp = sin(aAng.y);
  P.xz = position.xz*(h.xz-R) + d*(R-e+e*cp);
  P.y = position.y*(h.y-e) + e*sp;
  if(aAng.z>0.5) P.xz = vec2(0.0);
  Nn = vec3(d.x*cp, sp, d.y*cp);
  P.x += P.y*iShear; Nn = normalize(vec3(Nn.x, Nn.y - iShear*Nn.x, Nn.z));
}`;

/* `kt`/`kp`: facets per corner. The film keeps three of these and files each
 * unit by how large its radius is on screen. */
export function createUnits(kt, kp) {
  const s = solid(kt, kp);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.corner, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(s.corner, 3));
  g.setAttribute("aAng", new THREE.Float32BufferAttribute(s.ang, 3));
  g.setIndex(s.idx);
  g.instanceCount = N;
  const data = new Float32Array(N * STRIDE);
  const buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
  buf.setUsage(THREE.DynamicDrawUsage);
  const at = (n, size, off) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, size, off));
  at("iPos", 3, 0); at("iQuat", 4, 3); at("iSize", 3, 7); at("iRE", 2, 10); at("iCol", 3, 12); at("iMat", 3, 15); at("iShear", 1, 18);

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${HEAD}\nattribute vec3 iCol; attribute vec3 iMat; varying vec3 vCol; varying vec3 vMat;`)
      .replace("#include <beginnormal_vertex>", `vec3 uP, uN; unit(uP,uN); vec3 objectNormal = qrot(iQuat,uN);`)
      .replace("#include <begin_vertex>", `vec3 transformed = qrot(iQuat,uP)+iPos; vCol=iCol; vMat=iMat;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCol; varying vec3 vMat;`)
      .replace("#include <color_fragment>", `diffuseColor.rgb *= vCol;`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = vMat.y;`)
      .replace("#include <metalnessmap_fragment>", `float metalnessFactor = vMat.z;`)
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance += vCol*vMat.x;`);
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${HEAD}`)
      .replace("#include <begin_vertex>", `vec3 uP, uN; unit(uP,uN); vec3 transformed = qrot(iQuat,uP)+iPos;`);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.customDepthMaterial = depth;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, data, n: 0, flush() { g.instanceCount = this.n; mesh.visible = this.n > 0; buf.clearUpdateRanges(); buf.addUpdateRange(0, this.n * STRIDE); buf.needsUpdate = true; } };
}
