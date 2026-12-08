// @ts-check
/** Current private runtime entrypoints. Historical evidence stays in public for
 * local QA but is never implicitly included in a production bundle. */
export const RUNTIME_ASSETS = Object.freeze({
  adult: '/assets/cyrene-reactions-v12/manifest.json',
  technique: '/assets/cyrene-technique-v1/headpieces.glb',
  hair: '/assets/cyrene-hair-outline-v06/manifest.json',
  mini: '/assets/companions-v1/mini-cyrene/manifest.json',
  mem: '/assets/companions-v1/mem/manifest.json',
  miniRender: '/assets/companions-render-v1/mini-cyrene.json',
  memRender: '/assets/companions-render-v1/mem.json',
});

export const CYRENE_TECHNIQUE_HEADPIECES_SHA256 =
  '367fb753b00cfeed1eb7bbba0ef89b683c91994e719b86b2b5cc48cd33edd7bd';

// Separate Effect_02 sidecar. Keep the original headpiece bundle byte-identical.
export const CYRENE_WAIST_ASSETS = Object.freeze({
  mesh: Object.freeze({
    url: '/assets/cyrene-waist-v1/waist.glb',
    sha256: '206000ba2bd966179869354261369557e11469ba8977ec192a5e68f6b1e34e37',
  }),
  effect: Object.freeze({
    url: '/assets/cyrene-waist-v1/Eff_Avatar_Cyrene_00_Deco_EffectTex_01.png',
    sha256: '618f6e67f7643a96c6d41394eec5b6ba4bca38e5931145c8c65b8aaefa6c2118',
  }),
  ramp: Object.freeze({
    url: '/assets/cyrene-waist-v1/Eff_Avatar_Cyrene_00_Deco_ShinningRamp_03.png',
    sha256: '52f74d388feeb86451ec2d1db96059a08c35f4a6b1da7fb53c68c076b6315769',
  }),
});

// The decoration atlas is shared by the halo and both veils. Each remaining image
// binds to one sampler in SkinnedGPUParticles_Sequin.
export const CYRENE_TECHNIQUE_TEXTURES = Object.freeze({
  deco: Object.freeze({
    file: 'textures/Avatar_Cyrene_00_Deco_Color_A.png',
    sha256: '55d76e4166c2d19b9658401dc428bd6ec5b1d943ac7de5f1a117677a678516ff',
  }),
  atlas: Object.freeze({
    file: 'textures/IconRankStar_02B.png',
    sha256: 'cd3feac5b3f578effbc870a753c182d4e86da5bcd1e9bd375faa1b30481e93ad',
  }),
  colorRandom: Object.freeze({
    file: 'textures/Eff_Avatar_Cyrene_00_SkinnedGPUParticles_ColorRandom.png',
    sha256: 'fcabf4f5bff3369c6eb3250ee06bb1598da1bdd67e6d50abe3120240d2044c3b',
  }),
  colorOverLifetime: Object.freeze({
    file: 'textures/Eff_Avatar_Cyrene_00_SkinnedGPUParticles_ColorOverLifetime02.png',
    sha256: '4db6f8ad377acf2a1c907f32f11892e2e6e1515e3ce64e7487f3bf56709a9055',
  }),
  scaleOverLifetime: Object.freeze({
    file: 'textures/Eff_Avatar_Cyrene_00_SkinnedGPUParticles_ScaleOverLifetime.png',
    sha256: '7b328c0893cbff1559ec0ee040e14dfab45334ac9793614da66ea558f8398174',
  }),
});
