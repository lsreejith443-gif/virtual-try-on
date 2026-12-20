# Virtual Dress Try-On 2.0 Alpha

[Open the live fitting room](https://lsreejith443-gif.github.io/virtual-try-on/) · [Read the case study](https://lsreejith443-gif.github.io/projects/virtual-try-on.html) · [Sreejith L’s portfolio](https://lsreejith443-gif.github.io/)

I’m Sreejith L, a computer science student. I built this browser app to see how a garment photo could follow someone moving in a live camera feed. Upload a dress or top, adjust the cutout with the edge brush, and save a PNG of the result.

The live fitter samples the person mask at four heights to estimate upper-body width. It combines that estimate with pose landmarks, ignores abrupt unconfirmed changes in span, and checks garment width below the collar. Visible ankles provide a limit for long hemlines. This is a visual estimate, not a measurement of your clothing size.

Select Auto-fit to reacquire the body and clear manual adjustments. Use the arrows to move the garment in steps of half a percent of the visible frame. Show original temporarily hides the overlay. Resize down to 35% if the garment still looks too large.

After processing, choose Edit edges. Erase removes pixels and Restore paints the uploaded image back in. The brush diameter is 2–48 display pixels. Each stroke supports Undo, up to six recent strokes while editing. Apply edges recalculates garment alignment from the updated silhouette. Cancel discards the current edits.


Run `node serve.mjs` here with an existing Node.js installation. No package installation or build is needed. Open http://127.0.0.1:57941/?preview for click-to-start or http://127.0.0.1:57941/ for the original automatic permission request. Use a secure context such as localhost for camera access.

1. Start the camera and allow video access. No microphone is requested.
2. Upload a front-facing image of a dress or top alone, ideally a transparent PNG or a flat garment against a contrasting, evenly lit background. The limit is 16 MB per image.
3. Face the camera and keep both shoulders and hips visible. Step farther back for long garments. Use Length and Shoulders to compensate for differences in garment cuts. Drag to offset the overlay. Pause tracking to fix it in place.
4. Save snapshot exports the visible cropped frame. Stop camera releases the video tracks.

### How it works

MediaPipe Pose Landmarker Lite tracks four torso points. Fast motion gets less smoothing. The WebGL2 renderer samples the uploaded garment, follows shoulder angle, shifts toward the hips and changes width smoothly. It preserves the source silhouette below the hip line. Canvas 2D falls back to the original affine solver without variable taper.

Transparent garments bypass segmentation. A consistent border allows an early flood-fill preview while a background worker runs the original ormbg-ONNX model through Transformers.js. The cutout process adjusts edge transparency and reduces color fringes on uniform backgrounds. The worker downloads assets on demand, including about 44 MB of quantized weights. First use can be slow. Manual placement remains available on pose failure.

The app loads remote assets from Google, jsDelivr and Hugging Face. Camera frames and garment pixels are processed in the browser. This implementation uses landmark detection and foreground segmentation, with no image synthesis or diffusion. It estimates alignment in 2D. It cannot guarantee accurate sizing, correct layering of crossed arms, or reliable boundaries for lace, busy backgrounds, profile views or clothes photographed on another person.

### Local checks

Chrome with a synthetic moving camera stream, actual MediaPipe VIDEO inference, transparent and opaque garment fixtures, and WebGL2. See LIVE-TESTS.txt. The simulated subject shifted 145 pixels horizontally. The measured overlay center moved about 145 pixels in the opposite direction in the mirrored view. These checks do not establish physical webcam latency, fit across body types, phone performance or cross-browser compatibility.