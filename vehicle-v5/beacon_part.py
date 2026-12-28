#!/usr/bin/env python3
"""The phototransistor and the op-amp on the beacon receiver board, drawn from the photographs.

The SolidWorks part of the beacon receiver is a bare perfboard with a block on it. The real board carries a Lite-On
LTR-4206E, a 3 mm (T-1) phototransistor in black plastic, hand-soldered at a corner and bent over so that the lens looks
out past the board's edge (media/photos/gallery/beacon-receiver.jpg). On the car it sits at the board's front outer corner
and looks forward (media/photos/top-deck.jpg, an earlier build). The 8-pin chip in the middle is the TLV272 op-amp.
These two parts are what tells the beacon receiver from the two Vive boards beside it, so the site's models draw them:

  * the full model (assembly.glb, the Mechanical page) gets the phototransistor at its true size, raised 6 mm on its
    legs, and the chip with its legs. They are added to the beacon receiver's own node, so the parts index is unchanged.
  * the light model (assembly-lite.glb, the Overview stage) gets the phototransistor drawn 2.5 times larger than life,
    because at the stage's distance the true part is a few pixels. build_lite.py does that with large() from this file.

Both were chosen by Henry on 28 December 2026 from four examples. Added geometry is surface detail; the CAD files are
unchanged.

Run once from the repository root:  python3 vehicle-v5/beacon_part.py
It adds the true-size part to assembly.glb and prints the file's new SHA-256. Then run vehicle-v5/build_lite.py.
Needs numpy.
"""
import hashlib, json, struct, sys
from pathlib import Path
import numpy as np

MODEL = Path(__file__).resolve().parent / "assembly.glb"
BOARD_NODE = "beacon_receiver-1@Mecanum Robot Assembly"
LITE_NODE = BOARD_NODE + "/phototransistor"      # in the light model the large part is a node of its own, in the board's group
MM = 0.001
BOARD_TOP = 59.8          # mm, the perfboard's upper face in the car's frame (y up, the car faces -z)
BOARD = {"x": (-98.5, -50.5), "z": (-75.0, -26.0)}

MATERIALS = {
    "body": {"name": "Phototransistor black epoxy", "pbrMetallicRoughness": {"baseColorFactor": [0.010, 0.010, 0.014, 1], "metallicFactor": 0.0, "roughnessFactor": 0.5}},
    "lead": {"name": "Tinned lead", "pbrMetallicRoughness": {"baseColorFactor": [0.62, 0.63, 0.64, 1], "metallicFactor": 0.9, "roughnessFactor": 0.3}},
}
DRAWN = {m["name"] for m in MATERIALS.values()}


class Mesh:
    def __init__(self):
        self.points, self.normals, self.faces = [], [], []

    def add(self, points, normals, faces):
        base = sum(len(p) for p in self.points)
        self.points.append(np.asarray(points, float)); self.normals.append(np.asarray(normals, float))
        self.faces.append(np.asarray(faces, int) + base)

    def arrays(self):
        return np.vstack(self.points), np.vstack(self.normals), np.vstack(self.faces)


def frame(axis):
    """Two unit vectors square to the axis."""
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    side = np.cross(axis, [0, 1, 0] if abs(axis[1]) < .9 else [1, 0, 0]); side /= np.linalg.norm(side)
    return axis, side, np.cross(axis, side)


def tube(mesh, start, end, radius, steps=28, caps=(True, True)):
    start, end = np.asarray(start, float), np.asarray(end, float)
    axis, u, v = frame(end - start)
    angles = np.linspace(0, 2 * np.pi, steps, endpoint=False)
    ring = np.cos(angles)[:, None] * u + np.sin(angles)[:, None] * v
    points = np.vstack([start + ring * radius, end + ring * radius])
    faces = []
    for i in range(steps):
        j = (i + 1) % steps
        faces += [[i, j, steps + j], [i, steps + j, steps + i]]
    mesh.add(points, np.vstack([ring, ring]), faces)
    for at, way, on in ((start, -axis, caps[0]), (end, axis, caps[1])):
        if on:
            rim = at + ring * radius
            order = [[0, j, i] for i, j in zip(range(1, steps - 1), range(2, steps))] if way is not axis else [[0, i, j] for i, j in zip(range(1, steps - 1), range(2, steps))]
            mesh.add(rim, np.tile(way, (steps, 1)), order)


def dome(mesh, centre, axis, radius, steps=28, rings=8):
    centre = np.asarray(centre, float)
    axis, u, v = frame(axis)
    angles = np.linspace(0, 2 * np.pi, steps, endpoint=False)
    points, normals, faces = [], [], []
    for r in range(rings):
        lift = np.pi / 2 * r / rings
        ring = (np.cos(angles)[:, None] * u + np.sin(angles)[:, None] * v) * np.cos(lift) + axis * np.sin(lift)
        points.append(centre + ring * radius); normals.append(ring)
    points.append([centre + axis * radius]); normals.append([axis])
    for r in range(rings - 1):
        for i in range(steps):
            j = (i + 1) % steps
            a, b = r * steps, (r + 1) * steps
            faces += [[a + i, a + j, b + j], [a + i, b + j, b + i]]
    top, last = rings * steps, (rings - 1) * steps
    faces += [[last + i, last + (i + 1) % steps, top] for i in range(steps)]
    mesh.add(np.vstack(points), np.vstack(normals), faces)


def bar(mesh, low, high):
    low, high = np.minimum(low, high).astype(float), np.maximum(low, high).astype(float)
    for axis in range(3):
        for side, at in ((-1, low[axis]), (1, high[axis])):
            a, b = [k for k in range(3) if k != axis]
            corners = []
            for da, db in ((0, 0), (1, 0), (1, 1), (0, 1)):
                p = [0, 0, 0]; p[axis] = at; p[a] = (low, high)[da][a]; p[b] = (low, high)[db][b]
                corners.append(p)
            normal = [0, 0, 0]; normal[axis] = side
            faces = [[0, 1, 2], [0, 2, 3]]
            if np.dot(np.cross(np.subtract(corners[1], corners[0]), np.subtract(corners[2], corners[0])), normal) < 0:
                faces = [[0, 2, 1], [0, 3, 2]]
            mesh.add(corners, [normal] * 4, faces)


def phototransistor(base, axis, body, flange, length, leads_to, lead=0.5, pitch=2.54):
    """A round-bodied radial part. base: centre of the flange's underside (mm). axis: the way the lens looks.
    leads_to: list of points each lead passes through after leaving the flange, ending in the board."""
    parts = {"body": Mesh(), "lead": Mesh()}
    base = np.asarray(base, float); axis, u, v = frame(axis)
    tube(parts["body"], base, base + axis * 1.0, flange / 2)
    tube(parts["body"], base + axis * 1.0, base + axis * (length - body / 2), body / 2, caps=(False, False))
    dome(parts["body"], base + axis * (length - body / 2), axis, body / 2)
    for side, path in zip((-1, 1), leads_to):
        at = base + u * side * pitch / 2 if abs(u[0]) > .5 else base + v * side * pitch / 2
        for nxt in path:
            nxt = np.asarray(nxt, float)
            bar(parts["lead"], np.minimum(at, nxt) - lead / 2, np.maximum(at, nxt) + lead / 2)
            at = nxt
    return parts


def chip(parts, centre=(-71.0, -52.5)):
    """A DIP-8 over the plain block the CAD has in the middle of the board: 6.4 x 9.3 mm body, four legs a side."""
    x, z = centre
    bar(parts["body"], [x - 3.2, BOARD_TOP + .5, z - 4.65], [x + 3.2, BOARD_TOP + 3.8, z + 4.65])
    for side in (-1, 1):
        for k in range(4):
            at = z + (k - 1.5) * 2.54
            bar(parts["lead"], [x + side * 3.2, BOARD_TOP + 2.0, at - .25], [x + side * 3.95, BOARD_TOP + 2.3, at + .25])
            bar(parts["lead"], [x + side * 3.65, BOARD_TOP - .4, at - .25], [x + side * 3.95, BOARD_TOP + 2.3, at + .25])


def lying(scale=1.0, lift=0.0, past=4.0):
    """The part on its side at the front outer corner, looking forward, its tip `past` mm beyond the board's edge."""
    x, edge = -91.0, BOARD["z"][0]
    body, flange, length = 3.0 * scale, 3.8 * scale, 5.3 * scale
    y, z = BOARD_TOP + flange / 2 + lift, edge - past + length
    back = z + 2.5
    parts = phototransistor([x, y, z], [0, 0, -1], body, flange, length,
        [[[x - 1.27, y, back], [x - 1.27, BOARD_TOP - .4, back]], [[x + 1.27, y, back], [x + 1.27, BOARD_TOP - .4, back]]], lead=.5 * min(scale, 1.2))
    chip(parts)
    return parts


def true_size():
    """As built: the 3 mm part standing 6 mm clear of the pads on its legs, and the chip."""
    return lying(lift=6.0)


def large():
    """For the Overview stage: the same part 2.5 times larger than life and 3 mm up, and the chip."""
    return lying(scale=2.5, lift=3.0)


def add_to_model(path=MODEL):
    data = path.read_bytes()
    length = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + length])
    start = 20 + length
    blob = bytearray(data[start + 8:start + 8 + struct.unpack_from("<I", data, start)[0]])
    if any(m.get("name") in DRAWN for m in doc["materials"]):
        sys.exit(f"{path.name} already carries the drawn parts. Restore the file from git to add them afresh.")
    node = next(n for n in doc["nodes"] if n.get("name") == BOARD_NODE)
    if sum(1 for n in doc["nodes"] if n.get("mesh") == node["mesh"]) != 1:
        sys.exit("The beacon receiver's mesh is shared; the part cannot be added to it.")
    inverse = np.linalg.inv(np.array(node.get("matrix", np.eye(4).T.reshape(-1).tolist()), dtype=float).reshape(4, 4).T)

    def view(array, target):
        while len(blob) % 4: blob.append(0)
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(blob), "byteLength": array.nbytes, "target": target})
        blob.extend(array.tobytes())
        return len(doc["bufferViews"]) - 1

    triangles = 0
    for name, mesh in true_size().items():
        points, normals, faces = mesh.arrays()
        points = ((points * MM) @ inverse[:3, :3].T + inverse[:3, 3]).astype("<f4")       # into the node's own frame
        normals = (normals @ inverse[:3, :3].T).astype("<f4"); faces = faces.astype("<u2").reshape(-1)
        doc["materials"].append(MATERIALS[name])
        made = []
        for array, kind, target, extra in ((points, "VEC3", 34962, {"min": points.min(0).tolist(), "max": points.max(0).tolist()}),
                                           (normals, "VEC3", 34962, {}), (faces, "SCALAR", 34963, {})):
            doc["accessors"].append({"bufferView": view(array, target), "componentType": 5123 if kind == "SCALAR" else 5126,
                                     "count": len(array), "type": kind, **extra})
            made.append(len(doc["accessors"]) - 1)
        doc["meshes"][node["mesh"]]["primitives"].append({"attributes": {"POSITION": made[0], "NORMAL": made[1]}, "indices": made[2],
                                                          "material": len(doc["materials"]) - 1})
        triangles += len(faces) // 3
    while len(blob) % 4: blob.append(0)
    doc["buffers"][0]["byteLength"] = len(blob)
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf8")
    text += b" " * (-len(text) % 4)
    out = (struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(blob)) + struct.pack("<II", len(text), 0x4E4F534A) + text
           + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    path.write_bytes(out)
    print(f"{path.name}: {triangles} triangles added to {BOARD_NODE}; {len(out)} bytes, sha256 {hashlib.sha256(out).hexdigest()}")


if __name__ == "__main__":
    add_to_model()
