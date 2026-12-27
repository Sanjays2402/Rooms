"""Joins the frames of the walk into one moving picture for the README."""
from pathlib import Path
from PIL import Image

frames = [Image.open(p).convert("RGB").resize((960, 600), Image.LANCZOS) for p in sorted(Path("shots/walk").glob("*.png"))]
time = [1400] + [40] * (len(frames) - 2) + [900]
frames[0].save("docs/walk.webp", save_all=True, append_images=frames[1:], duration=time, loop=0, quality=80, method=5)
print(len(frames), "frames,", Path("docs/walk.webp").stat().st_size // 1024, "KB")
