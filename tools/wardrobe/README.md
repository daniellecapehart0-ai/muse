# Wardrobe tools (for Claude)

How Claude fills someone's MUSE Wardrobe from chat. Nothing here runs in the app.

1. **Photos of clothes** arrive in chat. Clean them:
   `python3 tools/wardrobe/clean.py <photos> --out work/clean`
   (first run: `pip install --break-system-packages "rembg[cpu]" pillow opencv-python-headless`; HEIC also needs `pillow-heif`)
2. Look at each cleaned photo and write `plan.json` (format in `build_import.py`): name, category, type,
   color, warmth 1–5, seasons, occasions, style tags. Skip anything blurry and say so.
3. **Outfits she's worn** (or photos of her in them) become looks with `source: "me"` and a `worn` entry.
4. **Pinterest boards** arrive as screenshots/saved pins: add them as `pins`, and read them for her style.
5. **New outfit ideas** use `source: "claude"` plus an `inspiration` line saying why it works and which pins it echoes.
   To style pieces already in her account, ask her for a backup (Settings › Backup › Export full backup) and pass it with `--base`.
6. Build the file and send it:
   `python3 tools/wardrobe/build_import.py plan.json --out muse-wardrobe-import.json [--base backup.json]`
   She imports it in MUSE: Settings › Backup › Choose backup file › **Add to my account**.
