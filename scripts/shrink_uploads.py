#!/usr/bin/env python3
"""Re-encode already stored meal photos to the current upload budget.

New uploads are capped by `save_uploaded_photo`, but files written before that
cap can still be several megabytes. This script walks the upload directory and
shrinks the full-size WebP files; thumbnails are already 400 px and are left
alone.

Dry run by default: it prints what would change and touches nothing.

    python scripts/shrink_uploads.py
    python scripts/shrink_uploads.py --apply
    python scripts/shrink_uploads.py --apply --backup
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

# Allow `python scripts/shrink_uploads.py` from the project root.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image, UnidentifiedImageError

from app.core.config import get_settings
from app.services.nutrition import MAX_PHOTO_DIMENSION, PHOTO_WEBP_QUALITY

# A file already under this size is unlikely to be worth a lossy round-trip.
MIN_BYTES_TO_RESHAPE = 350 * 1024


def _iter_photos(root: Path):
    for path in sorted(root.glob("*.webp")):
        if path.is_file():
            yield path


def _reshape(path: Path, apply: bool, backup: bool) -> tuple[int, int, bool]:
    before = path.stat().st_size
    try:
        with Image.open(path) as img:
            img.load()
            needs_resize = max(img.size) > MAX_PHOTO_DIMENSION
            if not needs_resize and before < MIN_BYTES_TO_RESHAPE:
                return before, before, False

            if apply:
                if backup:
                    backup_path = path.with_suffix(path.suffix + ".bak")
                    if not backup_path.exists():
                        os.replace(path, backup_path)
                        source = backup_path
                    else:
                        source = path
                else:
                    source = path

                with Image.open(source) as work:
                    work.load()
                    if max(work.size) > MAX_PHOTO_DIMENSION:
                        work.thumbnail(
                            (MAX_PHOTO_DIMENSION, MAX_PHOTO_DIMENSION),
                            Image.Resampling.LANCZOS,
                        )
                    if work.mode not in ("RGB", "L"):
                        work = work.convert("RGB")
                    tmp = path.with_suffix(path.suffix + ".tmp")
                    work.save(
                        tmp,
                        "WEBP",
                        quality=PHOTO_WEBP_QUALITY,
                        optimize=True,
                    )
                os.replace(tmp, path)
                after = path.stat().st_size
            else:
                # Estimate only: the real number comes from the re-encode.
                after = before
            return before, after, True
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        print(f"  SKIP unreadable {path.name}: {exc}")
        return before, before, False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="write changes")
    parser.add_argument(
        "--backup",
        action="store_true",
        help="keep the original next to it as <name>.webp.bak",
    )
    args = parser.parse_args()

    root = Path(get_settings().UPLOAD_DIR).resolve()
    if not root.is_dir():
        print(f"ERROR: upload directory not found: {root}")
        return 1

    total_before = 0
    total_after = 0
    changed = 0
    seen = 0
    for path in _iter_photos(root):
        seen += 1
        before, after, touched = _reshape(path, args.apply, args.backup)
        total_before += before
        total_after += after
        if touched:
            changed += 1
            if args.apply:
                print(f"  {path.name}: {before / 1024:.0f} KB -> {after / 1024:.0f} KB")
            else:
                print(f"  would shrink {path.name}: {before / 1024:.0f} KB")

    mode = "APPLIED" if args.apply else "DRY RUN"
    print(
        f"\n[{mode}] {changed}/{seen} file(s); "
        f"{total_before / 1024 / 1024:.1f} MB -> {total_after / 1024 / 1024:.1f} MB"
    )
    if not args.apply:
        print("Re-run with --apply to write the changes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
