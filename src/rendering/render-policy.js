import * as THREE from 'three';

// Web-only sampling policy: the decoded PNGs have no original mip chain.
// Generate LODs for spatial maps, never across unrelated ramp/LUT rows.
export function textureSamplingPolicy(property, maxAnisotropy = 1, quality = 'high') {
  const lookup = /Ramp|LUT/i.test(property);
  return {
    minFilter: lookup ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: !lookup,
    anisotropy: lookup ? 1 : Math.min(quality === 'economy' ? 2 : 8, maxAnisotropy),
    policy: lookup ? 'row-preserving-linear-no-mips' : 'web-generated-trilinear-mips',
  };
}

export function renderPixelRatio(quality, deviceRatio = 1) {
  return quality === 'economy' ? Math.min(1, deviceRatio) : Math.min(2, Math.max(1.5, deviceRatio));
}

export function outlineStyle(role, record = {}) {
  // Screenshot-guided Web calibration, not the original distance/width formula.
  // Hair was previously only .8625 CSS px; make its edge as legible as clothing.
  const baseline = { hair: 1.8, body: 1.65, face: 1.2 }[role] ?? 1.65;
  const nativeWidth = role === 'hair' ? .03 : .04;
  return {
    widthCssPixels: baseline * Math.max(0, Math.min(2, sourceFloat(record, '_OutlineWidth', nativeWidth) / nativeWidth)),
    // Face's source B=0 on 2986/3172 vertices. Applying the body/hair mask to
    // this unrecovered Face pass incorrectly erased the jaw/cheek silhouette.
    useVertexWidthMask: role !== 'face',
    facingLimit: role === 'hair' ? .995 : .98,
    linearColorGain: role === 'hair' ? .82 : .9,
    textureBlend: 'multiply-white-neutral',
  };
}

export function sourceFloat(record, key, fallback = 0) {
  const floats = Array.isArray(record?.floats)
    ? Object.fromEntries(record.floats.map((row) => [row.Key ?? row.name, row.Value ?? row.value])) : record?.floats;
  const value = floats?.[key];
  return value !== undefined && Number.isFinite(Number(value)) ? Number(value) : fallback;
}
