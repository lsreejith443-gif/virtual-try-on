# Virtual Dress Try-On 3.0 Beta

[Open the fitting room](https://lsreejith443-gif.github.io/virtual-try-on/)

Choose a sample or upload a front-facing photo of a dress or top. The photo can show someone wearing it. Click **Start camera**, allow video access and step back until your shoulders and hips are visible. Compare with the original or save a PNG snapshot. Stop the camera when finished.

## How the preview works

- A Web Worker runs the [quantized SegFormer clothing model](https://huggingface.co/Xenova/segformer_b2_clothes) through ONNX Runtime Web. It compares dress and upper-clothing scores with the remaining classes, keeps the largest connected garment and refines the boundary using the source colors.
- MediaPipe Pose Landmarker estimates shoulder angle, shoulder width and torso length in the source photo where possible. Live landmarks and a person mask drive a smoothed WebGL2 warp. A Canvas 2D fallback provides simpler alignment.
- **Settings** contains photo type, edge editing, auto-fit, size, length, shoulders, posture, position, flip, pause and reset. Choose **Garment alone** for product photos or ready-made transparent PNGs. This mode skips clothing parsing and uses the existing foreground model for opaque images. Choose **On a person** to require a garment mask.
- Images and camera frames are processed locally. The site downloads code and weights from jsDelivr, Hugging Face and Google. The first use can take a while. Sample photographs are AI-generated. Uploads accept JPEG, PNG and WebP up to 16 MB each, with eight wardrobe items per session.

## Limits

This is a 2D overlay for visual comparison. It cannot reconstruct occluded fabric, erase clothing underneath, simulate fabric physics or predict a physical size. One person facing forward with arms slightly apart works best. Hands across the body, multiple people, layers, hair, lace and low contrast can produce rough edges or incorrect selections. Use Settings to adjust the cutout. Browser support and speed depend on available memory, WebAssembly, WebGL and network access.

## Local development

Run `node serve.mjs` from the repository root, then visit http://127.0.0.1:57943/. Use localhost or HTTPS for camera access. No build step or API key is required.

Built by [Sreejith L](https://lsreejith443-gif.github.io/).

