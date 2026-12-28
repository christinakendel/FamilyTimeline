# Family timeline

An offline web app for a family history timeline. No build step and no server code.

## Put it online

Upload all files in this folder to any static web host that uses https, such as GitHub Pages or Netlify. Only the app is uploaded, never your family data.

## Install

- **Android (Chrome):** open the address, then menu > Add to Home screen > Install.
- **iPad, iPhone (Safari):** open the address, then Share > Add to Home Screen.

Open the app once from its icon while online. After that it works offline.

## Try it on a PC

    python -m http.server 8000

Then open http://localhost:8000.

## Files

- `model.js`: data structure, dates, rules for linking people, import checks
- `tree.js`: layout of the family tree
- `photos.js`: photo storage and the ZIP backup
- `gedcom.js`: import of GEDCOM files (.ged, .gdz)
- `app.js`: timeline, tree and table, legend, touch control, forms
- `index.html`: page and styles
- `sw.js`: offline copy of the app; raise the number in `V` after every change

Data is saved in the browser on each device. Use File > Export regularly as a backup. The ZIP holds `timeline.json` and a `photos` folder. New photos are reduced to 2400 pixels on the longer side, so keep your original scans.
