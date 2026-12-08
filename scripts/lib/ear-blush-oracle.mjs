// QA-only read-only decoder for the existing Face primitive. No GLTFLoader or mask selector.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import * as THREE from 'three';
export const EAR_MODEL_URL = new URL('../../public/assets/cyrene-companion-v10/avatar.glb', import.meta.url);
export function loadEarFixture(url = EAR_MODEL_URL) {
  const bytes = readFileSync(url), modelSha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(bytes.toString('ascii',0,4),'glTF');
  const jsonLength=bytes.readUInt32LE(12), doc=JSON.parse(bytes.toString('utf8',20,20+jsonLength));
  const header=20+jsonLength; assert.equal(bytes.readUInt32LE(header+4),0x004e4942);
  const binary=bytes.subarray(header+8,header+8+bytes.readUInt32LE(header));
  const types={5120:[Int8Array,'getInt8',1],5121:[Uint8Array,'getUint8',1],5122:[Int16Array,'getInt16',2],
    5123:[Uint16Array,'getUint16',2],5125:[Uint32Array,'getUint32',4],5126:[Float32Array,'getFloat32',4]};
  function accessor(index) {
    const a=doc.accessors[index], b=doc.bufferViews[a.bufferView]; assert.equal(a.sparse,undefined);
    const width={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type], [Type,method,size]=types[a.componentType];
    const values=new Type(a.count*width), view=new DataView(binary.buffer,binary.byteOffset,binary.byteLength);
    const offset=(b.byteOffset??0)+(a.byteOffset??0), stride=b.byteStride??width*size;
    for(let v=0;v<a.count;v++) for(let k=0;k<width;k++) values[v*width+k]=view[method](offset+v*stride+k*size,true);
    return new THREE.BufferAttribute(values,width,Boolean(a.normalized));
  }
  const meshIndex=doc.meshes.findIndex(m=>m.name==='Face'); assert.ok(meshIndex>=0);
  const primitive=doc.meshes[meshIndex].primitives[1]; assert.equal(primitive.material,5);
  const names={POSITION:'position',NORMAL:'normal',TEXCOORD_0:'uv',TEXCOORD_1:'uv1',COLOR_0:'color',COLOR_1:'color_1',COLOR_2:'color_2',JOINTS_0:'skinIndex',WEIGHTS_0:'skinWeight'};
  const geometry=new THREE.BufferGeometry();
  for(const [name,index] of Object.entries(primitive.attributes)) geometry.setAttribute(names[name],accessor(index));
  geometry.setIndex(accessor(primitive.indices));
  const material=new THREE.MeshBasicMaterial({name:doc.materials[primitive.material].name});
  const mesh=new THREE.SkinnedMesh(geometry,material); mesh.normalizeSkinWeights();
  const faceNode=doc.nodes.find(n=>n.name==='Face'&&n.mesh===meshIndex);
  mesh.skeleton={bones:doc.skins[faceNode.skin].joints.map(index=>({name:doc.nodes[index].name}))};
  return {mesh,modelSha256,association:{meshes:meshIndex,primitives:1},modelJson:doc};
}
