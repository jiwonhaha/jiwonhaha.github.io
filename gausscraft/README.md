# LEGO Edit Demo

In **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/(root)`, and save. After pushing the editor and its assets, open `gausscraft/studio/` under the site's URL. Choose **Open LEGO scene** to edit the bundled reconstruction and download the edited mesh or Gaussians. The scene and its Three.js 0.180.0 modules are served as static files.

To accept new photos from visitors, the site would need a separate HTTPS reconstruction service on a Mac that supports RealityKit Object Capture. The included server accepts local requests only.

## LEGO texture refinement

The published texture was refined using 80 of the 100 LEGO photographs. Ten additional views selected epoch 60 of 80. On the remaining ten views, the texture's RGB reprojection RMSE fell from 40.22 to 36.08 on a 0–255 scale. This measures color agreement at visible surface samples on the existing mesh. The mesh and camera poses come from the original 100-view reconstruction. The demo's Gaussian colors were then refitted using the refined texture and all 100 views.

With the Python dependencies below installed, you can run additional epochs from the repository root. This writes a candidate atlas to the output path and reports its held-out error.

```sh
scene=gausscraft/studio/samples/lego-scene
python3 gausscraft/local/refine_texture.py "$scene/model.obj" "$scene/model.mtl" \
  gausscraft/studio/samples/lego /tmp/lego-texture.png --epochs 80
```

# Local photo reconstruction editor

To reconstruct new photos, run the following from the repository root on a Mac that supports RealityKit Object Capture. The worker uses the Swift compiler from the Xcode Command Line Tools.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install numpy opencv-python
python3 gausscraft/local/server.py
```

Open <http://127.0.0.1:8000/gausscraft/studio/> and click **Reconstruct scene** to build the default LEGO bulldozer from 100 bundled views. To reconstruct your own subject, select **My photos** and choose overlapping photos.

The local editor opens the Gaussian reconstruction first. As you orbit, it blends visible samples from nearby registered photographs. Areas without a nearby observation use the fitted Gaussian color. When camera poses are unavailable, the editor samples the recovered texture.

Choose **Edit mesh** to see the shaded control surface and drag it with **Deform**. **View Gaussian reconstruction** shows how the edit affects the rendered object. **Show original for comparison** keeps the camera in place while switching poses. **Download mesh GLB** saves the edited geometry and texture. **Download Gaussian PLY** saves the bound splats with their fitted first-order spherical harmonics. The additional per-camera color samples are used in the local preview.

# Nerfies

This is the repository that contains source code for the [Nerfies website](https://nerfies.github.io).

If you find Nerfies useful for your work please cite:
```
@article{park2021nerfies
  author    = {Park, Keunhong and Sinha, Utkarsh and Barron, Jonathan T. and Bouaziz, Sofien and Goldman, Dan B and Seitz, Steven M. and Martin-Brualla, Ricardo},
  title     = {Nerfies: Deformable Neural Radiance Fields},
  journal   = {ICCV},
  year      = {2021},
}
```

# Website License
<a rel="license" href="http://creativecommons.org/licenses/by-sa/4.0/"><img alt="Creative Commons License" style="border-width:0" src="https://i.creativecommons.org/l/by-sa/4.0/88x31.png" /></a><br />This work is licensed under a <a rel="license" href="http://creativecommons.org/licenses/by-sa/4.0/">Creative Commons Attribution-ShareAlike 4.0 International License</a>.
