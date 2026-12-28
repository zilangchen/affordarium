#!/usr/bin/env python3
"""Build vehicle-v5/assembly-lite.glb, the light car for the Overview stage.

The full browser mesh (assembly.glb, 18 MB, 848 k triangles) stays on the fabrication page. This script
keeps every part a visitor can point at as its own node, and saves weight where nobody can see it:

  * the main controller board's 182 internal parts become one node, simplified;
  * dense purchased parts (driver board, Top Hat, motors, wheels, standoffs) are simplified;
  * the grey CAD floor slab is left out (the page draws a contact shadow instead);
  * the beacon receiver's phototransistor and chip, which the full mesh carries at true size, are drawn here 2.5 times
    larger than life as a node of their own (beacon_part.py), so the board reads from the stage's distance;
  * positions are stored as 16-bit integers and normals as 8-bit, with the scale in each node's matrix
    (glTF KHR_mesh_quantization). stage.js reads this; orbit.js does not need to.

Run from the repository root:  python3 vehicle-v5/build_lite.py
Needs numpy and fast-simplification (pip install numpy fast-simplification).
"""
import json, struct, sys
from pathlib import Path
import numpy as np
import fast_simplification

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import beacon_part

ROOT = Path(__file__).resolve().parent
SOURCE, OUT = ROOT / "assembly.glb", ROOT / "assembly-lite.glb"

# Share of triangles kept, by the start of the node name. First match wins; parts not listed keep every triangle.
KEEP = [
    ("YD-ESP32-S3-", 0.12), ("D24A-", 0.08), ("Tophat-", 0.45),
    ("motor assembly_", {"麦轮": 0.5}), ("Standoff", 0.35), ("M3x10", 0.35), ("TOF200C", 0.7),
    ("MG996R", 0.6), ("tof_base", 0.7), ("镜向tof_base", 0.7),
]
DROP = ("ground-1@",)
MERGE = "YD-ESP32-S3-"            # nodes with this prefix are merged into one node per material
CREASE = np.cos(np.radians(38))   # faces that meet at less than this angle share a smooth normal
MIN_TRIANGLES = 120               # meshes smaller than this are never simplified

COMPONENT = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}


def read_glb(path):
    data = path.read_bytes()
    length = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + length])
    start = 20 + length
    return doc, memoryview(data)[start + 8:start + 8 + struct.unpack_from("<I", data, start)[0]]


def accessor(doc, binary, index):
    acc = doc["accessors"][index]
    view = doc["bufferViews"][acc["bufferView"]]
    width = {"SCALAR": 1, "VEC3": 3}[acc["type"]]
    dtype = np.dtype("<" + COMPONENT[acc["componentType"]])
    offset = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride") or dtype.itemsize * width
    raw = np.frombuffer(binary, dtype=np.uint8, count=(acc["count"] - 1) * stride + dtype.itemsize * width, offset=offset)
    if stride == dtype.itemsize * width:
        return raw.view(dtype).reshape(acc["count"], width)
    rows = np.lib.stride_tricks.as_strided(raw, shape=(acc["count"], dtype.itemsize * width), strides=(stride, 1))
    return np.ascontiguousarray(rows).view(dtype).reshape(acc["count"], width)


def weld(points, faces):
    """Join vertices that sit at the same place, so hard-edged CAD shells are closed before simplifying."""
    keys = np.round(points / 2e-6).astype(np.int64)
    _, first, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    faces = inverse.reshape(-1)[faces]
    good = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    return points[first], faces[good]


def simplify(points, faces, keep):
    if keep >= 1 or len(faces) < MIN_TRIANGLES:
        return points, faces
    target = max(MIN_TRIANGLES // 2, int(len(faces) * keep))
    out_points, out_faces = fast_simplification.simplify(points.astype(np.float32), faces.astype(np.int32),
                                                         target_count=target, agg=3)[:2]
    return np.asarray(out_points, dtype=np.float64), np.asarray(out_faces, dtype=np.int64)


def creased(points, faces, reference=None):
    """Give each corner the average normal of the faces around its vertex that lie within the crease angle."""
    a, b, c = points[faces[:, 0]], points[faces[:, 1]], points[faces[:, 2]]
    weighted = np.cross(b - a, c - a)                        # length is twice the area
    area = np.linalg.norm(weighted, axis=1)
    good = area > 1e-14
    faces, weighted, area = faces[good], weighted[good], area[good]
    unit = weighted / area[:, None]
    corner_vertex = faces.reshape(-1)
    corner_face = np.repeat(np.arange(len(faces)), 3)
    order = np.argsort(corner_vertex, kind="stable")
    sorted_vertex, sorted_face = corner_vertex[order], corner_face[order]
    starts = np.flatnonzero(np.r_[True, sorted_vertex[1:] != sorted_vertex[:-1], True])
    normals = np.empty((len(corner_vertex), 3))
    for s, e in zip(starts[:-1], starts[1:]):
        ring = sorted_face[s:e]
        if e - s == 1:
            normals[order[s]] = unit[ring[0]]
            continue
        near = unit[ring] @ unit[ring].T >= CREASE          # which faces of the ring count as one smooth surface
        total = near.astype(float) @ weighted[ring]
        length = np.linalg.norm(total, axis=1)
        length[length == 0] = 1
        normals[order[s:e]] = total / length[:, None]
    # One output vertex per distinct (position, normal) pair.
    key = np.c_[corner_vertex, np.round(normals * 127).astype(np.int64)]
    _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return points[corner_vertex[first]], normals[first], inverse.reshape(-1, 3)


def main():
    doc, binary = read_glb(SOURCE)
    materials = doc.get("materials", [])
    chunks, views, accessors, meshes, nodes = [], [], [], [], []
    cache = {}
    stats = {"before": 0, "after": 0, "vertices": 0}

    def push(array, target):
        offset = sum(len(c) for c in chunks)
        data = array.tobytes()
        data += b"\0" * (-len(data) % 4)
        chunks.append(data)
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(array.tobytes()), "target": target})
        return len(views) - 1

    def emit_mesh(name, parts, keep):
        """parts: list of (material, points, faces). Returns (mesh index, centre, scale) of the quantised mesh."""
        built = []
        for material, points, faces in parts:
            stats["before"] += len(faces)
            points, faces = weld(points, faces)
            points, faces = simplify(points, faces, keep)
            if not len(faces):
                continue
            built.append((material, *creased(points, faces)))
        everything = np.concatenate([p for _, p, _, _ in built])
        low, high = everything.min(0), everything.max(0)
        centre, scale = (low + high) / 2, max((high - low).max() / 2, 1e-9) / 32767
        primitives = []
        for material, points, normals, faces in built:
            stats["after"] += len(faces); stats["vertices"] += len(points)
            vertex = np.zeros(len(points), dtype=[("p", "<i2", 3), ("pad", "<i2"), ("n", "i1", 3), ("pad2", "i1")])
            vertex["p"] = np.round((points - centre) / scale).astype(np.int16)
            vertex["n"] = np.clip(np.round(normals * 127), -127, 127).astype(np.int8)
            view = push(vertex, 34962); views[view]["byteStride"] = 12
            quant = vertex["p"]
            accessors.append({"bufferView": view, "byteOffset": 0, "componentType": 5122, "count": len(points), "type": "VEC3",
                              "min": quant.min(0).tolist(), "max": quant.max(0).tolist()})
            accessors.append({"bufferView": view, "byteOffset": 8, "componentType": 5120, "normalized": True, "count": len(points), "type": "VEC3"})
            small = len(points) < 65536
            index = faces.astype("<u2" if small else "<u4").reshape(-1)
            accessors.append({"bufferView": push(index, 34963), "componentType": 5123 if small else 5125, "count": len(index), "type": "SCALAR"})
            primitive = {"attributes": {"POSITION": len(accessors) - 3, "NORMAL": len(accessors) - 2}, "indices": len(accessors) - 1}
            if material is not None:
                primitive["material"] = material
            primitives.append(primitive)
        meshes.append({"name": name, "primitives": primitives})
        return len(meshes) - 1, centre, scale

    def placed(matrix, centre, scale):
        m = np.array(matrix, dtype=float).reshape(4, 4).T        # glTF matrices are column-major
        local = np.eye(4); local[:3, :3] *= scale; local[:3, 3] = centre
        return [round(float(v), 9) for v in (m @ local).T.reshape(-1)]

    def keep_for(name):
        share = next((share for prefix, share in KEEP if name.startswith(prefix)), 1.0)
        if isinstance(share, dict):                               # by a word in the part's own name
            share = next((value for word, value in share.items() if word in name.split("/")[-1]), 1.0)
        return share

    merged = {}                                                  # material -> (points list, faces list, vertex count)
    merged_name = None
    for index in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        node = doc["nodes"][index]
        name = node["name"]
        if name.startswith(DROP):
            continue
        matrix = node.get("matrix", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
        if name.startswith(MERGE):
            merged_name = merged_name or name.split("/")[0] + "/merged"
            m = np.array(matrix, dtype=float).reshape(4, 4).T
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                points = accessor(doc, binary, prim["attributes"]["POSITION"]).astype(float) @ m[:3, :3].T + m[:3, 3]
                faces = accessor(doc, binary, prim["indices"]).reshape(-1, 3).astype(np.int64)
                bucket = merged.setdefault(prim.get("material"), [[], [], 0])
                bucket[0].append(points); bucket[1].append(faces + bucket[2]); bucket[2] += len(points)
            continue
        if node["mesh"] not in cache:
            parts = [(prim.get("material"), accessor(doc, binary, prim["attributes"]["POSITION"]).astype(float),
                      accessor(doc, binary, prim["indices"]).reshape(-1, 3).astype(np.int64))
                     for prim in doc["meshes"][node["mesh"]]["primitives"]
                     if not (name == beacon_part.BOARD_NODE and materials[prim["material"]].get("name") in beacon_part.DRAWN)]
            cache[node["mesh"]] = emit_mesh(doc["meshes"][node["mesh"]].get("name", name), parts, keep_for(name))
        mesh, centre, scale = cache[node["mesh"]]
        nodes.append({"name": name, "mesh": mesh, "matrix": placed(matrix, centre, scale)})
        if name == beacon_part.BOARD_NODE:                       # the true-size part was left out above; the large one stands in for it
            index_of = {m.get("name"): i for i, m in enumerate(materials)}
            parts = []
            for key, shape in beacon_part.large().items():
                points, _, faces = shape.arrays()
                parts.append((index_of[beacon_part.MATERIALS[key]["name"]], points * beacon_part.MM, faces.astype(np.int64)))
            mesh, centre, scale = emit_mesh("beacon phototransistor, drawn large", parts, 1.0)
            nodes.append({"name": beacon_part.LITE_NODE, "mesh": mesh, "matrix": placed([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], centre, scale)})
    if merged:
        parts = [(material, np.concatenate(p), np.concatenate(f)) for material, (p, f, _) in merged.items()]
        mesh, centre, scale = emit_mesh("controller board", parts, keep_for(MERGE))
        nodes.append({"name": merged_name, "mesh": mesh, "matrix": placed([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], centre, scale)})

    payload = b"".join(chunks)
    out = {"asset": {"version": "2.0", "generator": "Affordarium · v5 vehicle, lite mesh for the Overview",
                     "extras": {"source": "assembly.glb", "builtBy": "vehicle-v5/build_lite.py"}},
           "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
           "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
           "materials": materials, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(payload)}]}
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf8")
    text += b" " * (-len(text) % 4)
    OUT.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(payload)) + struct.pack("<II", len(text), 0x4E4F534A) + text
                    + struct.pack("<II", len(payload), 0x004E4942) + payload)
    print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.2f} MB, {len(nodes)} nodes, {len(meshes)} meshes, "
          f"{stats['before']} -> {stats['after']} triangles in unique meshes, {stats['vertices']} vertices")


if __name__ == "__main__":
    sys.exit(main())
