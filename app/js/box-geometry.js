/**
 * box-geometry.js — pure cuboid geometry builder (extracted from the viewport
 * for testability). Returns pivot-relative BufferGeometry + the pivot point,
 * so meshes rotate around their joint (pose mode) instead of the world origin.
 *
 * UV convention (WebGL, three.js): v = 0 is the BOTTOM of the texture image.
 * A face's visual-bottom vertex must get the lower v (texture-rect bottom row),
 * i.e. NOT the vTop value — this was a real rendering bug caught in review.
 */

import * as THREE from '../vendor/three.module.js';

export const FACE_ORDER = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
export const FACE_KEYS = { px: 'right', nx: 'left', py: 'up', ny: 'down', pz: 'front', nz: 'back' };
export const FACE_SHADE = { py: 1.0, ny: 0.55, pz: 0.92, nz: 0.72, px: 0.8, nx: 0.66 };

/**
 * @param el      element {from, to, uv, overlay, origin?}
 * @param texW,texH texture size
 * @returns {{ geometry: THREE.BufferGeometry, pivot: [number,number,number] }}
 */
export function buildBoxGeometry(el, texW, texH) {
  const [x0, y0, z0] = el.from, [x1, y1, z1] = el.to;
  const pivot = el.origin || [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const corners = {
    pz: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], // v0 bottom-left … v3 top-left
    nz: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    px: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
    nx: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
    py: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
    ny: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
  };

  FACE_ORDER.forEach((face, fi) => {
    const rect = el.uv[FACE_KEYS[face]];
    const base = fi * 4;
    const u0 = rect.x / texW, u1 = (rect.x + rect.w) / texW;
    const vTop = 1 - rect.y / texH;            // texture-row at rect top
    const vBot = 1 - (rect.y + rect.h) / texH; // texture-row at rect bottom
    // v0,v1 are visual-bottom vertices → vBot; v2,v3 visual-top → vTop
    const uvsFace = [[u0, vBot], [u1, vBot], [u1, vTop], [u0, vTop]];
    const shade = FACE_SHADE[face] * (el.overlay ? 1.06 : 1);
    corners[face].forEach((c, i) => {
      positions.push(c[0] - pivot[0], c[1] - pivot[1], c[2] - pivot[2]);
      uvs.push(...uvsFace[i]);
      colors.push(shade, shade, shade);
    });
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return { geometry, pivot };
}
