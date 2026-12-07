"""Refine a single diffuse atlas using registered views of a reconstructed mesh."""
import argparse
from pathlib import Path
import json

import cv2
import numpy as np

from fit_gaussians import fit_view, load_faces, read_view, sample_rgb, surface_samples


def observations(obj, material, photos):
    triangles, uv, materials, maps = load_faces(obj, material)
    if len(maps) != 1:
        raise ValueError("Choose a mesh with one diffuse texture.")
    face, weights, _, xyz, frames, prior = surface_samples(triangles, uv, materials, maps)
    barycentric = np.column_stack([1 - weights.sum(axis=1), weights])
    coordinates = np.einsum('ni,nij->nj', barycentric, uv[face])
    extent = np.linalg.norm(np.ptp(xyz, axis=0))
    cameras = json.loads(obj.with_name('cameras.json').read_text())
    # Sufficient statistics for squared RGB error at each surface sample:
    # sum of weights, weighted RGB and weighted squared RGB norm.
    totals = np.zeros((3, len(face), 5), dtype=np.float64)
    views = [0, 0, 0]
    for i, camera in enumerate(sorted(cameras, key=lambda view: view['file'])):
        image = read_view(photos / Path(camera['file']).name)
        if image is None:
            raise ValueError(f"Missing photo: {camera['file']}")
        observation = fit_view(image, np.asarray(camera['camera'], 'f').T, xyz, frames, prior, extent)
        if observation is None:
            continue
        ids, _, rgb, confidence = observation
        split = {8: 1, 9: 2}.get(i % 10, 0)
        # Use confidence to suppress occlusions during fitting. Evaluate every
        # visible observation equally in the validation and test photos.
        weight = confidence if split == 0 else np.ones_like(confidence)
        totals[split, ids, 0] += weight
        totals[split, ids, 1:4] += rgb * weight[:, None]
        totals[split, ids, 4] += (rgb * rgb).sum(axis=1) * weight
        views[split] += 1
    if min(views) == 0:
        raise ValueError("Need registered photos in all three splits for texture refinement.")
    print(f"Registered views: {views[0]} training, {views[1]} validation, {views[2]} test", flush=True)
    return maps[0], coordinates, totals


def reprojection_mse(colors, totals):
    w, target, squared = totals[:, 0], totals[:, 1:4], totals[:, 4]
    error = squared - 2 * np.sum(target * colors, axis=1) + w * np.sum(colors * colors, axis=1)
    return error.sum() / (3 * w.sum())


def refine(obj, material, photos, output, epochs):
    texture, uv, (training, validation, test) = observations(obj, material, photos)
    original = cv2.imread(str(texture), cv2.IMREAD_COLOR)
    h, w = original.shape[:2]
    x = np.clip(uv[:, 0] * w - .5, 0, w - 1)
    y = np.clip((1 - uv[:, 1]) * h - .5, 0, h - 1)
    ix, iy = x.astype(int), y.astype(int)
    dx, dy = x - ix, y - iy
    # Backpropagate through the same four bilinear texels used in the editor.
    taps = [(np.minimum(iy + j, h-1) * w + np.minimum(ix + i, w-1), wx * wy)
            for i, wx in enumerate((1-dx, dx)) for j, wy in enumerate((1-dy, dy))]
    support = sum(np.bincount(ids, weights=coef * training[:, 0], minlength=h*w)
                  for ids, coef in taps).reshape(h, w)
    # Smooth the updates across subpixel gaps and anchor weakly observed texels
    # to the original image. Fine detail already present in the atlas is retained.
    def smooth(values):
        return cv2.GaussianBlur(values, (5, 5), .9)
    denominator = smooth(support) + 1.
    atlas = original.astype('f')
    best = original
    colors = sample_rgb(original, x, y)
    best_loss = reprojection_mse(colors, validation)
    baseline = reprojection_mse(colors, test)
    best_epoch = 0
    for epoch in range(1, epochs + 1):
        residual = training[:, 1:4] - training[:, :1] * colors
        gradient = np.zeros((h*w, 3), dtype='f')
        for ids, coef in taps:
            np.add.at(gradient, ids, coef[:, None] * residual)
        correction = smooth(gradient.reshape(h, w, 3))[:, :, ::-1] * 255
        atlas += .5 * (correction - .25 * (atlas - original)) / denominator[:, :, None]
        np.clip(atlas, 0, 255, out=atlas)
        candidate = np.rint(atlas).astype('uint8')
        colors = sample_rgb(candidate, x, y)
        loss = reprojection_mse(colors, validation)
        if loss < best_loss:
            best, best_loss, best_epoch = candidate, loss, epoch
    if not cv2.imwrite(str(output), best):
        raise OSError(f"Could not save {output}")
    final = reprojection_mse(sample_rgb(best, x, y), test)
    print(f"Selected epoch {best_epoch}/{epochs} by validation MSE. "
          f"Held-out texture RGB RMSE (0–255): {255*np.sqrt(baseline):.3f} → {255*np.sqrt(final):.3f}.")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('obj', type=Path)
    parser.add_argument('mtl', type=Path)
    parser.add_argument('photos', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--epochs', type=int, default=60)
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error('--epochs must be positive')
    refine(args.obj, args.mtl, args.photos, args.output, args.epochs)
