# MD Safiqul Islam — Portfolio

A personal portfolio website for **MD Safiqul Islam** (Web & App Developer from
Bangladesh) featuring a **scroll-driven 300-frame portrait animation** (turns
smoothly from back to front as you scroll down, and back again when scrolling
up). Built with plain **HTML + CSS + JavaScript** — no build step required.

## Run locally

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in a browser. (A local server is required so
`fetch()` can load the frame sequence inside `frames/`.)

## Project structure

| File / Folder | Purpose |
|---|---|
| `index.html` | Content, metadata & layout |
| `css/styles.css` | Design system, responsive rules & scrim |
| `js/main.js` | 300-frame scroll portrait engine & interactions |
| `frames/ezgif-frame-001.jpg` … `300.jpg` | 300 portrait frames (720×1280, ~31.8 MB total) |
| `assets/portrait.jpg` | Portrait shown in the About section |
| `assets/resume.pdf` | Placeholder CV — replace with your own |
| `assets/og.png` | Social share preview (1200×630) |
| `.nojekyll` | Tells GitHub Pages to serve files directly |
| `.gitignore` | Excludes `.hopweb/` (local HopWeb MySQL data) |

> **Important:** Do NOT upload the `.hopweb/` folder to GitHub — it is ~126 MB of
> local HopWeb MySQL data and is not part of the website.

## Deploy on GitHub Pages

1. Create a new public repository on GitHub (e.g., `portfolio` or
   `<username>.github.io`).
2. Push these files (excluding `.hopweb/`): `index.html`, `css/`, `js/`,
   `assets/`, `frames/`, `.nojekyll`, `.gitignore`, `README.md`.
   - Because `frames/` contains 300 images, using `git push` is much easier
     than drag-and-drop (GitHub's web uploader allows 100 files per batch).
3. Go to **Repository → Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**, pick
   **`main`** and **`/ (root)`**, then click **Save**.
5. After 1–2 minutes, your site will be live at:
   `https://<username>.github.io/<repo-name>/`
   (or `https://<username>.github.io/` if the repo is named
   `<username>.github.io`).
