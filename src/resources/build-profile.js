// Node, the Skill's config-free Vite server and the regular build use the private profile.
export const demoMode = import.meta.env?.RP_STUDIO_DEMO === true;
export const optionalResourceTimeoutMs = demoMode ? 30000 : undefined;

// Only approved source hashes have a corresponding sanitized build artifact.
export function motionDigest(sourceHash) {
  return demoMode ? import.meta.env.RP_DEMO_MOTION_HASHES[sourceHash] : sourceHash;
}
