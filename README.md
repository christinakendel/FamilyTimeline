# Family timeline

An offline web app for a family history timeline. No build step and no server code.

## Put it online

Upload all files in this folder to any static web host that uses https, such as GitHub Pages or Netlify. Your family data is not part of it.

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
- `share.js`: encrypted share files
- `library.js`, `library/`: ready-made timelines
- `app.js`: timeline, tree and table, legend, touch control, forms
- `index.html`: page and styles
- `sw.js`: offline copy of the app; raise the number in `V` after every change

Data is saved in the browser on each device. Use File > Export regularly as a backup. The ZIP holds the project as JSON and a `photos` folder. New photos are reduced to 2400 pixels on the longer side, so keep your original scans.

## Share a timeline

File > Create share link makes an encrypted file such as `smith.family` and a link such as `https://USERNAME.github.io/REPO/?open=smith#KEY`. Upload the file next to `index.html` and send the link. The key is only in the link, never in the file or on the server. Never put a link into this repository.

## Fill the library

Put JSON or ZIP exports into the folder `library`. On GitHub Pages they appear in the app by themselves, named after the file: `Cuban_History.zip` becomes "Cuban History". This needs a public repository.

`library/index.json` is optional. It adds titles and descriptions, and on other hosts it is the list of files:

    [{"file": "Example_family.json", "title": "Example family", "description": "An invented family"}]

Everything in the library is public, so never put your own family there.

## Import and open

File > Import adds a file to the open project. File > Open Project replaces it.
