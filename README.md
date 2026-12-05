# Keychain Studio

Generate a plain, flat 3D-printable backing and a matching sticker from one image.

## Host on GitHub Pages

In the GitHub repository, open **Settings → Pages** and set **Source** to **Deploy from a branch**, then select **main** and **/docs**. Once the deploy succeeds, share the Pages URL shown in **Settings → Pages**.

After editing the app, run `npm run build -- --pages` and commit the updated `docs/` directory to publish your changes.

The site processes artwork and generates both files in the browser. It needs no Python server, database, or API keys, and it does not upload images.

## Run locally

Use Node.js 24.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Run `npm run build` to generate the deployable site in `dist/`.

## Make a keychain

1. Upload a PNG, JPEG or WebP image. Automatic mode uses transparency when available and otherwise cuts around the full image. For a flat background, try **Remove solid background** and adjust its tolerance. Outline extraction keeps the largest connected shape and cuts its outer perimeter.
2. Set sticker width, backing thickness and border. Drag the loop around the preview or pick an edge. Set the hole diameter and wall width or turn the loop off.
3. Download one sticker file and one 3MF. Open the 3MF in your slicer and print the backing flat. Cut and apply the sticker to the smooth face before adding the resin by hand.

### Silhouette Studio

- **Designer Edition or higher:** Open the SVG to load the embedded artwork and pre-drawn outer cut path. In **Send**, enable cutting for the red path and turn cutting off for the artwork. Set the cut path line thickness to 0 pt for printing.
- **Basic Edition with PNG Auto Trace:** Select PNG in the app, then enable PNG Auto Trace in Studio’s Import preferences. Open the exported transparent PNG and check that Studio created an outer cut line. A Studio version without PNG Auto Trace needs the SVG workflow or a manual trace.
- **PNG import size:** Try **PNG · Silhouette sizing (72 DPI)** if Studio enlarges the PNG on import. It uses fewer pixels so an importer that assumes 72 DPI opens the cut line close to the selected size. For sharper printing, export the high-resolution PNG, measure the cut line in Studio, then scale the artwork and cut line together by the desired width divided by the imported cut line width.
- **Print & Cut:** Enable registration marks in the Studio document. Confirm the sticker width matches the preview, since import scaling can vary, and print at 100%.

The SVG and 3MF use millimetres. The optional PNG also records its intended physical size in its resolution metadata.
