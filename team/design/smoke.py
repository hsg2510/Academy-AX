"""AX-FIG-03. Run with Hermes' Pillow installation; no network or account required."""

import base64
import io
import unittest

from PIL import Image

from .client import preview


class Screenshot(unittest.TestCase):
    def test_AX_FIG_03_dimensions_and_blank_capture(self):
        target = {"width": 640, "height": 400}
        image = Image.new("RGB", (320, 200), "white")

        def packet():
            out = io.BytesIO()
            image.save(out, format="PNG")
            return {"content": [{"type": "image", "data": base64.b64encode(out.getvalue()).decode()}]}

        with self.assertRaises(ValueError):
            preview(packet(), target)
        image.paste("black", (10, 20, 90, 60))
        self.assertTrue(preview(packet(), target).startswith(b"\x89PNG"))
        with self.assertRaises(ValueError):
            preview(packet(), {"width": 320, "height": 600})
        with self.assertRaises(ValueError):
            preview({"content": [{"type": "text", "text": "https://example.invalid/asset"}]}, target)
