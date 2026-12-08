import { AlwaysStencilFunc, KeepStencilOp, ReplaceStencilOp } from 'three';

// A QA foreground plane for checking that an occluder can neither emit nor
// receive character bloom/diffusion. Preserve the source alpha cutout and depth.
export function installOpticalOccluder(mesh) {
  const source = mesh.material, originalOrder = mesh.renderOrder;
  const beauty = source.clone();
  Object.assign(beauty, {
    toneMapped: false, fog: false, stencilWrite: true, stencilRef: 0,
    stencilFunc: AlwaysStencilFunc, stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp, stencilZPass: ReplaceStencilOp,
  });
  const black = beauty.clone();
  black.color.set(0);
  mesh.renderOrder = 1;
  mesh.material = beauty;
  return {
    setRenderPass(pass) { mesh.material = pass === 'beauty' ? beauty : black; },
    dispose() {
      mesh.material = source; mesh.renderOrder = originalOrder;
      beauty.dispose(); black.dispose();
    },
  };
}
