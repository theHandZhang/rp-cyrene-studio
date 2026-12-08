import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { deriveEarRegions, buildEarBlushMask, EAR_BLUSH_MODEL_SHA256, EAR_BLUSH_TRIANGLES } from '../../src/rendering/ear-blush-mask.js';
import { loadEarFixture, EAR_MODEL_URL } from '../../scripts/lib/ear-blush-oracle.mjs';
const local = { skip: existsSync(EAR_MODEL_URL) ? false : 'Requires ignored local v10 GLB; pure fixtures still run' };
function fixture() {
  const skeleton={bones:['Head_M','EarL_00_JNT','EarR_00_JNT','JawdnEnd_M','HairL_00_JNT'].map(name=>({name}))};
  const points=[[.05,1.4,0],[.09,1.42,.01],[.13,1.45,0],[.05,1.45,.01],[-.05,1.4,0],[-.09,1.42,.01],[-.13,1.45,0],[-.05,1.45,.01],[0,1.4,.08],[.03,1.45,.08],[-.03,1.45,.08],[.07,1.5,.02],[.1,1.52,.03],[.12,1.49,.02]];
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(points.flatMap(()=>[0,0,1]),3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(points.flatMap((_,i)=>[i/points.length,.1]),2));
  const joints=new THREE.Uint16BufferAttribute(new Uint16Array(points.length*4),4), weights=new THREE.Float32BufferAttribute(new Float32Array(points.length*4),4);
  const setSkin=(v,rows)=>{for(let k=0;k<4;k++){joints.setComponent(v,k,rows[k]?.[0]??0);weights.setComponent(v,k,rows[k]?.[1]??0);}};
  points.forEach((_,v)=>setSkin(v,[[0,1]]));
  setSkin(1,[[1,.5],[0,.5]]);setSkin(2,[[1,1]]);setSkin(5,[[2,.5],[0,.5]]);setSkin(6,[[2,1]]);
  setSkin(9,[[3,1]]);setSkin(10,[[3,.5],[0,.5]]);for(const v of [11,12,13])setSkin(v,[[4,1]]);
  geometry.setAttribute('skinIndex',joints);geometry.setAttribute('skinWeight',weights);
  geometry.setIndex([0,1,2,0,2,3,4,5,6,4,6,7,8,9,10,11,12,13]);
  return {geometry,skeleton,setSkin};
}
function isolation(g,values){for(let i=0;i<g.index.count;i+=3){const r=[0,1,2].map(k=>values[g.index.getX(i+k)*2]);assert.ok(r.every(v=>v===0)||r.every(v=>v===1));}}
test('ear raw-index components include Head-only roots, exclude face/hair and soften toward root',()=>{
  const f=fixture(), r=deriveEarRegions(f.geometry,f.skeleton);
  assert.deepEqual(r.selectedVertices,[0,1,2,3,4,5,6,7]);assert.deepEqual(r.selectedTriangles,[0,1,2,3]);
  for(const v of [0,3,4,7]){assert.equal(r.values[v*2],1);assert.equal(r.values[v*2+1],0);}
  for(const v of [2,6])assert.equal(r.values[v*2+1],1);
  for(const v of [1,5])assert.ok(r.values[v*2+1]>0&&r.values[v*2+1]<1);
  for(let v=8;v<14;v++){assert.equal(r.values[v*2],0);assert.equal(r.values[v*2+1],0);}
  isolation(f.geometry,r.values);
});
test('ear derivation does not mutate source attributes, indices or bone identities',()=>{
  const f=fixture(), before=Object.fromEntries(Object.entries(f.geometry.attributes).map(([k,v])=>[k,[...v.array]])), ix=[...f.geometry.index.array];
  deriveEarRegions(f.geometry,f.skeleton);
  assert.deepEqual(Object.fromEntries(Object.entries(f.geometry.attributes).map(([k,v])=>[k,[...v.array]])),before);assert.deepEqual([...f.geometry.index.array],ix);
});
test('ear matching rejects connected face or bilateral components, never position-welds seams',()=>{
  const a=fixture();a.setSkin(1,[[1,.5],[3,.5]]);assert.throws(()=>deriveEarRegions(a.geometry,a.skeleton),/unexpected bones/);
  const b=fixture();b.geometry.index.setX(6,0);assert.throws(()=>deriveEarRegions(b.geometry,b.skeleton),/both ears/);
  const c=fixture();c.geometry.attributes.position.setXYZ(8,.05,1.4,0);
  assert.deepEqual(deriveEarRegions(c.geometry,c.skeleton).selectedVertices,[0,1,2,3,4,5,6,7]);
});
test('malformed ear geometry rejects before source mutation',()=>{
  const cases=[f=>f.geometry.attributes.position.setX(0,NaN),f=>f.geometry.attributes.uv.setX(0,Infinity),
    f=>f.geometry.attributes.skinWeight.setX(0,-.1),f=>f.geometry.attributes.skinWeight.setXYZW(0,0,0,0,0),
    f=>f.geometry.attributes.skinIndex.setX(0,99),f=>f.geometry.index.setX(0,99),f=>f.geometry.deleteAttribute('uv'),
    f=>f.skeleton.bones.push({name:'EarL_00_JNT'}),f=>{f.skeleton.bones[1].name='unknown';},f=>f.geometry.attributes.position.setX(0,-.05),
    f=>{const a=new THREE.Float32BufferAttribute([...f.geometry.attributes.skinIndex.array],4);a.setX(0,.5);f.geometry.setAttribute('skinIndex',a);}];
  for(const mutate of cases){const f=fixture();mutate(f);assert.throws(()=>deriveEarRegions(f.geometry,f.skeleton),/Ear blush:/);}
});
test('actual v10 GLB matches all 210 ear triangles, six islands and unchanged source data',local,()=>{
  const f=loadEarFixture();assert.equal(f.modelSha256,EAR_BLUSH_MODEL_SHA256);
  const before=Object.fromEntries(Object.entries(f.mesh.geometry.attributes).map(([k,v])=>[k,[...v.array]]));
  const r=buildEarBlushMask(f);assert.equal(r.attribute.count,3172);assert.equal(r.selectedVertices.length,169);
  assert.deepEqual(r.selectedTriangles,EAR_BLUSH_TRIANGLES);assert.equal(r.diagnostics.selectedComponentCount,6);
  assert.equal(r.diagnostics.sides.left.vertices,84);assert.equal(r.diagnostics.sides.right.vertices,85);
  assert.equal(r.diagnostics.nativeEarMaskRecovered,false);assert.equal(r.diagnostics.newTextureCreated,false);
  isolation(f.mesh.geometry,r.attribute.array);const selected=new Set(r.selectedVertices);
  for(let v=0;v<3172;v++){assert.equal(r.attribute.getX(v),selected.has(v)?1:0);assert.ok(r.attribute.getY(v)>=0&&r.attribute.getY(v)<=1);if(!selected.has(v))assert.equal(r.attribute.getY(v),0);}
  assert.deepEqual(Object.fromEntries(Object.entries(f.mesh.geometry.attributes).map(([k,v])=>[k,[...v.array]])),before);
});
test('strict ear binding rejects incorrect model, primitive, material, skin and altered domains',local,()=>{
  const cases=[f=>{f.modelSha256='0'.repeat(64);},f=>{f.association.primitives=0;},f=>{f.association.meshes=99999;},
    f=>{f.mesh.material.name='WEB__Cyrene_00_Mat_Hair';},f=>{f.mesh.skeleton.bones[0].name+='wrong';},f=>f.mesh.geometry.setDrawRange(0,3),
    f=>f.mesh.geometry.attributes.position.setX(0,NaN),
    f=>{const r=deriveEarRegions(f.mesh.geometry,f.mesh.skeleton);f.mesh.geometry.attributes.uv.setY(r.selectedVertices[0],.999);},
    f=>{f.modelJson.meshes[f.association.meshes].primitives[1].material=6;},
    f=>{const ix=f.mesh.geometry.index,a=[0,1,2].map(k=>ix.getX(k)),b=[0,1,2].map(k=>ix.getX(2531*3+k));for(let k=0;k<3;k++){ix.setX(k,b[k]);ix.setX(2531*3+k,a[k]);}}];
  for(const mutate of cases){const f=loadEarFixture();mutate(f);assert.throws(()=>buildEarBlushMask(f),/Ear blush:/);}
});
