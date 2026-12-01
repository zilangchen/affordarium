/* Export only the selected placed nodes from our indexed, texture-free vehicle GLB. */
"use strict";
globalThis.R6FabricationGLB = (model, selection, sourceHash, source="r6-v4-color.glb", revision="v4") => {
  const {doc,bin}=model,ids=[...new Set(selection)].sort((a,b)=>a-b);
  if(!ids.length || ids.some(id=>!Number.isInteger(id)||!doc.nodes[id])) throw Error("Select a saved CAD instance first.");
  if(doc.buffers.length!==1 || doc.images || doc.textures || doc.extensionsRequired) throw Error("Unsupported source model resources.");
  const align=bytes=>Math.ceil(bytes/4)*4;
  const remap=items=>new Map([...new Set(items)].map((value,idx)=>[value,idx]));
  const meshIds=remap(ids.map(id=>doc.nodes[id].mesh));
  const primitives=Array.from(meshIds.keys()).flatMap(id=>doc.meshes[id].primitives);
  if(primitives.some(p=>p.targets || p.extensions)) throw Error("Unsupported source CAD primitive.");
  const accessorIds=remap(primitives.flatMap(p=>[...Object.values(p.attributes),p.indices]));
  const materialIds=remap(primitives.map(p=>p.material).filter(id=>id!==undefined));
  const viewIds=remap(Array.from(accessorIds.keys(),id=>doc.accessors[id].bufferView));
  const buffers=[];
  let offset=0;
  const bufferViews=Array.from(viewIds.keys(),id=>{
    const view=doc.bufferViews[id],start=view.byteOffset||0;
    if(view.buffer!==0 || start+view.byteLength>bin.byteLength) throw Error("Invalid source geometry buffer.");
    const out={...view,buffer:0,byteOffset:offset};
    buffers.push({offset,data:bin.subarray(start,start+view.byteLength)});
    offset=align(offset+view.byteLength);
    return out;
  });
  const nodes=ids.map(id=>({...doc.nodes[id],mesh:meshIds.get(doc.nodes[id].mesh)}));
  const meshes=Array.from(meshIds.keys(),id=>{
    const mesh=doc.meshes[id];
    return {...mesh,primitives:mesh.primitives.map(p=>{
      const attributes=Object.fromEntries(Object.entries(p.attributes).map(([key,a])=>[key,accessorIds.get(a)]));
      const primitive={...p,attributes,indices:accessorIds.get(p.indices)};
      if(p.material!==undefined) primitive.material=materialIds.get(p.material);
      return primitive;
    })};
  });
  const accessors=Array.from(accessorIds.keys(),id=>{
    const a=doc.accessors[id];
    if(a.sparse) throw Error("Unsupported sparse source geometry.");
    return {...a,bufferView:viewIds.get(a.bufferView)};
  });
  const result={asset:{version:"2.0",generator:"Affordarium · selected CAD geometry",
      extras:{source:revision==="v4"?"r6-v4-color.glb":source,sourceSha256:sourceHash,sourceNodeIds:ids,
        coordinates:"Saved "+revision+" vehicle placement, metres"}},
    scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,meshes,
    materials:Array.from(materialIds.keys(),id=>doc.materials[id]),accessors,bufferViews,buffers:[{byteLength:offset}]};
  const json=new TextEncoder().encode(JSON.stringify(result)), jsonLength=align(json.length);
  const start=28+jsonLength, bytes=new Uint8Array(start+offset),header=new DataView(bytes.buffer);
  header.setUint32(0,0x46546c67,true);header.setUint32(4,2,true);header.setUint32(8,bytes.length,true);
  header.setUint32(12,jsonLength,true);header.setUint32(16,0x4e4f534a,true);
  bytes.fill(32,20,20+jsonLength);bytes.set(json,20);
  header.setUint32(20+jsonLength,offset,true);header.setUint32(24+jsonLength,0x004e4942,true);
  for(const span of buffers) bytes.set(span.data,start+span.offset);
  return new Blob([bytes],{type:"model/gltf-binary"});
};
