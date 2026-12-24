from __future__ import annotations

import struct
from pathlib import Path

from PyQt6.QtCore import QBuffer, QIODevice, QPointF, Qt
from PyQt6.QtGui import QColor, QImage, QPainter, QPainterPath, QPen


def render_winpulse_image(size: int) -> QImage:
    img = QImage(size, size, QImage.Format.Format_RGBA8888)
    img.fill(Qt.GlobalColor.transparent)

    painter = QPainter(img)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)

    pad = size * 0.08
    radius = size * 0.22
    painter.setBrush(QColor("#14171E"))
    painter.setPen(QPen(QColor("#60CDFF"), max(1.0, size * 0.045)))
    painter.drawRoundedRect(pad, pad, size - 2 * pad, size - 2 * pad, radius, radius)

    # Pulse waveform mark
    path = QPainterPath()
    y_mid = size * 0.54
    path.moveTo(size * 0.20, y_mid)
    path.lineTo(size * 0.34, y_mid)
    path.lineTo(size * 0.43, size * 0.30)
    path.lineTo(size * 0.55, size * 0.72)
    path.lineTo(size * 0.65, y_mid)
    path.lineTo(size * 0.80, y_mid)

    pulse_pen = QPen(QColor("#60CDFF"), max(1.5, size * 0.075))
    pulse_pen.setCapStyle(Qt.PenCapStyle.RoundCap)
    pulse_pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
    painter.setPen(pulse_pen)
    painter.setBrush(Qt.BrushStyle.NoBrush)
    painter.drawPath(path)
    painter.end()
    return img


def _image_to_png_bytes(img: QImage) -> bytes:
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    return bytes(buf.data())


def write_ico(target_path: Path, sizes: tuple[int, ...] = (16, 24, 32, 48, 64, 128, 256)) -> None:
    png_blobs = [_image_to_png_bytes(render_winpulse_image(s)) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    directory = bytearray()
    for size, blob in zip(sizes, png_blobs):
        dim = 0 if size >= 256 else size
        directory.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(blob), offset))
        offset += len(blob)

    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_bytes(header + bytes(directory) + b"".join(png_blobs))


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    write_ico(root / "assets" / "WinPulse.ico")

    msix_assets = root / "packaging" / "Assets"
    msix_assets.mkdir(parents=True, exist_ok=True)
    for filename, size in (
        ("Square44x44Logo.png", 44),
        ("Square150x150Logo.png", 150),
        ("StoreLogo.png", 50),
    ):
        render_winpulse_image(size).save(str(msix_assets / filename), "PNG")
    print("Generated WinPulse.ico and MSIX Assets PNGs.")


if __name__ == "__main__":
    main()
