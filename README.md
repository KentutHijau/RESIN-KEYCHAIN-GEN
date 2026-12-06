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

1. Upload a PNG, JPEG or WebP image. Automatic mode uses transparency when available and otherwise cuts around the full image. For a flat background, try **Remove solid background** and adjust its tolerance.
2. Set the sticker border width and colour. The border widens each artwork region and adds short bridges where needed to make one outer cut. Sticker width measures the finished cut, including its border. Set the backing thickness and border separately. Drag the loop around the preview or pick an edge.
3. Download one sticker file and one 3MF. Open the 3MF in your slicer and print the backing flat. Cut and apply the sticker to the smooth face before adding the resin by hand.

**Resin rim** is on by default. It raises the outer edge of the whole backing, including the keyring tab, and adds a raised collar around the through-hole. The default rim is **0.4 mm high** and **0.4 mm wide**. Increase **Backing border** for more room around the sticker. The app widens the backing border when needed to leave at least **0.25 mm** per side between the sticker and the rim. The default backing thickness is **1.0 mm** to the sticker seat, for a total height of **1.4 mm** with the default rim.

### Silhouette Studio

- **Designer Edition or higher:** Open the SVG to load the embedded artwork and pre-drawn outer cut path. In **Send**, enable cutting for the red path and turn cutting off for the artwork. Set the cut path line thickness to 0 pt for printing.
- **Basic Edition with PNG Auto Trace:** Select PNG in the app, then enable PNG Auto Trace in Studio’s Import preferences. Open the exported transparent PNG and check that Studio created an outer cut line. A Studio version without PNG Auto Trace needs the SVG workflow or a manual trace.
- **PNG import size:** Choose **PNG · Silhouette sizing (72 DPI)** to open the cut line close to the selected size on importers that assume 72 DPI. **PNG · High-resolution print** preserves more detail and records the intended physical size in the file. If Studio scales the high-resolution PNG on import, resize the artwork and cut line together, using the cut line width as the reference.
- **Print & Cut:** Enable registration marks in the Studio document. Confirm the sticker width matches the preview, since import scaling can vary, and print at 100%.

The SVG and 3MF use millimetres. The optional PNG also records its intended physical size in its resolution metadata.
