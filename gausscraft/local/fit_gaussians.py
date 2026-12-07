"""Fit surface-bound Gaussian appearance in the rest pose from registered photographs."""
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def load_faces(obj, mtl):
    vertices, uvs, faces, texcoords, material_ids = [], [], [], [], []
    maps = {}
    for line in mtl.read_text().splitlines():
        if line.startswith("newmtl "):
            name = line[7:].strip()
        elif line.startswith("map_Kd "):
            maps[name] = mtl.parent / line[7:].strip()
    names = list(maps)
    material = 0
    for line in obj.read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == "v":
            vertices.append(fields[1:4])
        elif fields[0] == "vt":
            uvs.append(fields[1:3])
        elif fields[0] == "usemtl":
            material = names.index(fields[1])
        elif fields[0] == "f":
            corners = [tuple(map(int, c.split("/")[:2])) for c in fields[1:]]
            for k in range(1, len(corners) - 1):
                tri = [corners[0], corners[k], corners[k + 1]]
                faces.append([c[0] - 1 for c in tri])
                texcoords.append([c[1] - 1 for c in tri])
                material_ids.append(material)
    return (np.asarray(vertices, 'f')[faces], np.asarray(uvs, 'f')[texcoords],
            np.asarray(material_ids), list(maps.values()))


def sample_rgb(image, x, y):
    x = np.clip(x, 0, image.shape[1] - 1)
    y = np.clip(y, 0, image.shape[0] - 1)
    ix, iy = x.astype(int), y.astype(int)
    jx, jy = np.minimum(ix + 1, image.shape[1] - 1), np.minimum(iy + 1, image.shape[0] - 1)
    fx, fy = (x - ix)[:, None], (y - iy)[:, None]
    rgb = ((1 - fy) * ((1 - fx) * image[iy, ix] + fx * image[iy, jx])
           + fy * ((1 - fx) * image[jy, ix] + fx * image[jy, jx]))
    return (rgb[:, ::-1] / 255).astype('f')


def surface_samples(tri, texcoords, material_ids, maps):
    ab, ac = tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    cross = np.cross(ab, ac)
    areas = np.linalg.norm(cross, axis=1)
    if not areas.sum() > 0:
        raise ValueError("The recovered mesh has no surface area.")
    # Split each face into n² equal-area triangles, placing a Gaussian at each centroid.
    divisions = np.clip(np.rint(np.sqrt(areas * (280000 / areas.sum()))), 1, 48).astype(int)
    face_ids, weights, widths = [], [], []
    for n in np.unique(divisions):
        ids = np.flatnonzero((divisions == n) & (areas > 0))
        if not len(ids):
            continue
        grid = []
        for i in range(n):
            for j in range(n - i):
                grid.append(((i + 1/3) / n, (j + 1/3) / n))
                if i + j < n - 1:
                    grid.append(((i + 2/3) / n, (j + 2/3) / n))
        face_ids.append(np.repeat(ids, n*n))
        weights.append(np.tile(np.array(grid, dtype='f'), (len(ids), 1)))
        widths.append(np.full(len(ids) * n*n, .52/n, dtype='f'))
    face = np.concatenate(face_ids)
    weights = np.concatenate(weights)
    bary = np.column_stack([1 - weights.sum(axis=1), weights])
    xyz = np.einsum('ni,nij->nj', bary, tri[face])
    uv = np.einsum('ni,nij->nj', bary, texcoords[face])
    rgb = np.empty((len(face), 3), dtype='f')
    for mat, path in enumerate(maps):
        image = cv2.imread(str(path))
        if image is None:
            raise ValueError("A reconstructed color texture could not be read.")
        selected = material_ids[face] == mat
        rgb[selected] = sample_rgb(image, uv[selected, 0] * image.shape[1] - .5,
                                   (1 - uv[selected, 1]) * image.shape[0] - .5)
    normal = unit(cross)
    tangent = unit(ab)
    frame = np.stack([tangent, np.cross(normal, tangent), normal], axis=1)
    return face, weights, np.concatenate(widths), xyz, frame[face], rgb


def read_view(path):
    image = cv2.imread(str(path))
    if image is None and path.suffix.lower() in {'.heic', '.heif'}:
        # ImageIO on macOS also decodes HEIC on OpenCV builds without that codec.
        converted = path.with_suffix('.fit.jpg')
        result = subprocess.run(['sips', '-Z', '800', '-s', 'format', 'jpeg', str(path),
                                 '--out', str(converted)], capture_output=True)
        if result.returncode == 0:
            image = cv2.imread(str(converted))
        converted.unlink(missing_ok=True)
    if image is not None and max(image.shape[:2]) > 800:
        scale = 800 / max(image.shape[:2])
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return image


def fit_view(image, transform, xyz, frames, prior, extent):
    # RealityKit supplies camera-to-world poses, with -Z forward and +Y up.
    relative = xyz - transform[:3, 3]
    local = relative @ transform[:3, :3]
    direction = unit(-relative)
    facing = np.einsum('ij,ij->i', frames[:, 2], direction)
    ids = np.flatnonzero((local[:, 2] < -1e-5) & (facing > .12))
    if len(ids) < 32:
        return None
    depth = -local[ids, 2]
    rays = local[ids, :2] / depth[:, None]
    rays[:, 1] *= -1
    h, w = image.shape[:2]
    center = np.array([(w-1)/2, (h-1)/2])
    size = max(w, h)
    # Poses omit lens intrinsics. Estimate focal length using color reprojection,
    # excluding hidden surface samples with a coarse depth buffer.
    def project(focal):
        return rays * focal + center

    def visible(pixels):
        cell = 4
        gw, gh = (w+cell-1)//cell, (h+cell-1)//cell
        col = np.clip(pixels[:, 0].astype(int)//cell, 0, gw-1)
        row = np.clip(pixels[:, 1].astype(int)//cell, 0, gh-1)
        valid = ((pixels[:, 0] >= 0) & (pixels[:, 0] < w-1) &
                 (pixels[:, 1] >= 0) & (pixels[:, 1] < h-1))
        zbuf = np.full(gw*gh, np.inf, dtype='f')
        cell_id = row*gw + col
        np.minimum.at(zbuf, cell_id[valid], depth[valid])
        return valid & (depth <= zbuf[cell_id] + extent * .014)

    guess = visible(project(size))
    sample = np.flatnonzero(guess)
    if len(sample) < 32:
        return None
    sample = sample[::max(1, len(sample)//1600)]
    def loss(f):
        xy = rays[sample] * f + center
        color = sample_rgb(image, xy[:, 0], xy[:, 1])
        return np.minimum(np.abs(color - prior[ids[sample]]), .4).mean()
    candidates = size * np.geomspace(.30, 4, 24)
    coarse = min(candidates, key=loss)
    focal = min(coarse * np.linspace(.92, 1.08, 17), key=loss)
    pixels = project(focal)
    keep = visible(pixels)
    xy = pixels[keep]
    ids = ids[keep]
    color = sample_rgb(image, xy[:, 0], xy[:, 1])
    residual = np.abs(color - prior[ids]).mean(axis=1)
    # Downweight occlusions, imperfect camera estimates and atlas seam outliers.
    weight = facing[ids] ** 2 / (1 + (residual / .10) ** 2)
    local_dir = np.einsum('nij,nj->ni', frames[ids], direction[ids])
    return ids, np.column_stack([np.ones(len(ids), 'f'), local_dir]), color, weight


def capture_views(views, center, limit=24):
    # Cover the orbit with a bounded set of photos, starting with the editor's
    # opening angle. Nearby splats will then draw detail from the same cameras.
    if not views:
        return []
    directions = unit(np.asarray([view['camera'][3][:3] for view in views]) - center)
    index = np.argmax(directions @ unit(np.array([.8, .45, 1])))
    proximity = np.full(len(views), -1.)
    chosen = []
    for _ in range(min(limit, len(views))):
        chosen.append(index)
        proximity = np.maximum(proximity, directions @ directions[index])
        proximity[chosen] = 2.
        index = np.argmin(proximity)
    return chosen


def fit(obj, mtl, images, progress):
    tri, uv, materials, maps = load_faces(obj, mtl)
    face, weights, widths, xyz, frames, prior = surface_samples(tri, uv, materials, maps)
    count = len(xyz)
    # Regularized per-Gaussian least squares: RGB(d) = base + Lx*dx + Ly*dy + Lz*dz.
    # An atlas prior supplies the DC term for patches visible in very few input views.
    lhs = np.tile(np.diag(np.array([1., 2., 2., 2.], 'f')), (count, 1, 1))
    rhs = np.zeros((count, 4, 3), 'f')
    rhs[:, 0] = prior
    used = 0
    extent = np.linalg.norm(np.ptp(xyz, axis=0))
    cameras = obj.parent / 'cameras.json'
    views = json.loads(cameras.read_text()) if cameras.exists() else []
    views.sort(key=lambda v: v['file'])
    center = (xyz.min(axis=0) + xyz.max(axis=0)) / 2
    chosen = capture_views(views, center)
    captures = {}
    for i, view in enumerate(views):
        image = read_view(images / Path(view['file']).name)
        if image is None:
            continue
        observation = fit_view(image, np.asarray(view['camera'], 'f').T, xyz, frames, prior, extent)
        if observation is not None:
            ids, design, rgb, weight = observation
            weighted = design * weight[:, None]
            lhs[ids] += weighted[:, :, None] * design[:, None, :]
            rhs[ids] += weighted[:, :, None] * rgb[:, None, :]
            if i in chosen:
                samples = np.zeros((count, 4), 'uint8')
                samples[ids, :3] = np.rint(rgb * 255)
                samples[ids, 3] = np.rint(255 * np.clip(weight ** .35 * 1.8, 0, 1))
                captures[i] = samples
            used += 1
        progress(i + 1, len(views))
    appearance = np.linalg.solve(lhs, rhs)
    if not np.isfinite(appearance).all():
        raise ValueError("Gaussian appearance fitting failed.")
    # Each packed record binds to the OBJ triangle order (also used by OBJLoader).
    records = np.empty((count, 16), dtype='<f4')
    records[:, 0] = face
    records[:, 1:3] = weights
    records[:, 3] = widths
    records[:, 4:] = appearance.reshape(count, 12)
    output = obj.parent / 'gaussians.bin'
    with output.open('wb') as f:
        f.write(b'FGS2' if captures else b'FGS1')
        f.write(np.array([count, len(tri), used], '<u4').tobytes())
        records.tofile(f)
        if captures:
            retained = [i for i in chosen if i in captures]
            f.write(np.asarray([len(retained)], '<u4').tobytes())
            for i in retained:
                f.write(np.asarray(views[i]['camera'][3][:3], '<f4').tobytes())
                captures[i].tofile(f)
    return output.name, used
