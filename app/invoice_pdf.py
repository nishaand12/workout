"""An invoice as a one-page PDF. Written out by hand so the app needs no PDF library.

The page follows the usual layout: the invoice number and dates, who it is from and who it is
billed to, the amount due, the lines, and the totals. Text is set in the two fonts every PDF
reader carries (Helvetica and Helvetica Bold), in the Windows Latin character set.
"""
import base64
import binascii
import struct
import zlib
from datetime import date
from typing import List, Optional, Tuple

PAGE_W, PAGE_H = 612, 792
LEFT, RIGHT = 34, 578
BAND = (0.11, 0.13, 0.16)
TILE = (0.11, 0.13, 0.16)
MUTED = 0.42
LINK = (0.25, 0.32, 0.85)
MAX_ITEMS = 10

# Advance widths (per 1000 units) of characters 32 to 126.
_REGULAR = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]
_BOLD = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
]


def _latin(text) -> bytes:
    clean = "".join(ch if ch >= " " else " " for ch in str(text or ""))
    return clean.encode("cp1252", "replace")


def text_width(text, size: float, bold: bool = False) -> float:
    table = _BOLD if bold else _REGULAR
    total = 0
    for code in _latin(text):
        total += table[code - 32] if 32 <= code <= 126 else 556
    return total * size / 1000.0


def wrap(text, width: float, size: float, bold: bool = False) -> List[str]:
    """Break text into lines no wider than width. A single long word is cut."""
    lines: List[str] = []
    for paragraph in str(text or "").splitlines() or [""]:
        line = ""
        for word in paragraph.split():
            while text_width(word, size, bold) > width and len(word) > 1:
                cut = len(word) - 1
                while cut > 1 and text_width(word[:cut], size, bold) > width:
                    cut -= 1
                if line:
                    lines.append(line)
                    line = ""
                lines.append(word[:cut])
                word = word[cut:]
            trial = f"{line} {word}".strip()
            if line and text_width(trial, size, bold) > width:
                lines.append(line)
                line = word
            else:
                line = trial
        lines.append(line)
    return lines


def money(cents: int, symbol: str = "$") -> str:
    cents = int(cents or 0)
    sign = "-" if cents < 0 else ""
    cents = abs(cents)
    return f"{sign}{symbol}{cents // 100:,}.{cents % 100:02d}"


def long_date(value) -> str:
    """2024-10-03 as October 3, 2024."""
    try:
        day = value if isinstance(value, date) else date.fromisoformat(str(value))
    except ValueError:
        return str(value or "")
    return f"{day:%B} {day.day}, {day.year}"


# ---------------------------------------------------------------------------
# The logo. JPEG data goes in as it is. A PNG is unpacked to plain pixels, with
# its see-through channel kept as a mask. Anything else is left off the page.
# ---------------------------------------------------------------------------
class _Image:
    def __init__(self, width, height, colors, data, filter_name, mask=None, light=False):
        self.width, self.height, self.colors = width, height, colors
        self.data, self.filter_name, self.mask, self.light = data, filter_name, mask, light


def _jpeg(raw: bytes) -> Optional[_Image]:
    at = 2
    while at + 9 < len(raw):
        if raw[at] != 0xFF:
            at += 1
            continue
        marker = raw[at + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            at += 2
            continue
        size = struct.unpack(">H", raw[at + 2:at + 4])[0]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            height, width = struct.unpack(">HH", raw[at + 5:at + 9])
            parts = raw[at + 9]
            if parts not in (1, 3) or not width or not height:
                return None
            return _Image(width, height, parts, raw, "/DCTDecode")
        at += 2 + size
    return None


def _png(raw: bytes) -> Optional[_Image]:
    at, header, packed = 8, None, b""
    while at + 8 <= len(raw):
        size, kind = struct.unpack(">I4s", raw[at:at + 8])
        body = raw[at + 8:at + 8 + size]
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", body[:13])
        elif kind == b"IDAT":
            packed += body
        elif kind == b"IEND":
            break
        at += 12 + size
    if not header:
        return None
    width, height, depth, kind, _, _, interlace = header
    channels = {0: 1, 2: 3, 4: 2, 6: 4}.get(kind)
    if depth != 8 or not channels or interlace or not width or not height or width * height > 1_500_000:
        return None
    rows = zlib.decompress(packed)
    stride = width * channels
    if len(rows) < (stride + 1) * height:
        return None
    pixels = bytearray(stride * height)
    before = bytearray(stride)
    for row in range(height):
        start = row * (stride + 1)
        how = rows[start]
        line = bytearray(rows[start + 1:start + 1 + stride])
        if how == 1:
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 255
        elif how == 2:
            for i in range(stride):
                line[i] = (line[i] + before[i]) & 255
        elif how == 3:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + before[i]) >> 1)) & 255
        elif how == 4:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                up = before[i]
                corner = before[i - channels] if i >= channels else 0
                guess = left + up - corner
                near_left, near_up, near_corner = abs(guess - left), abs(guess - up), abs(guess - corner)
                if near_left <= near_up and near_left <= near_corner:
                    pick = left
                elif near_up <= near_corner:
                    pick = up
                else:
                    pick = corner
                line[i] = (line[i] + pick) & 255
        elif how != 0:
            return None
        pixels[row * stride:(row + 1) * stride] = line
        before = line
    color_channels = 1 if kind in (0, 4) else 3
    if kind in (4, 6):
        alpha = bytes(pixels[color_channels::channels])
        color = bytearray(width * height * color_channels)
        for c in range(color_channels):
            color[c::color_channels] = pixels[c::channels]
        color = bytes(color)
    else:
        alpha, color = None, bytes(pixels)
    # A logo made for the app's dark bar is mostly white: it needs a dark tile behind it on paper.
    light = False
    if alpha is not None:
        seen = total = 0
        step = max(1, (width * height) // 4000)
        for i in range(0, width * height, step):
            if alpha[i] > 128:
                seen += 1
                at_pixel = i * color_channels
                total += sum(color[at_pixel:at_pixel + color_channels]) / color_channels
        light = bool(seen) and total / seen > 170
    return _Image(
        width, height, color_channels, zlib.compress(color), "/FlateDecode",
        mask=zlib.compress(alpha) if alpha is not None else None, light=light,
    )


_logo_cache: dict = {}


def read_logo(data_url: str) -> Optional[_Image]:
    """The gym's logo, ready to place on the page, or None when it cannot be used."""
    data_url = (data_url or "").strip()
    if not data_url:
        return None
    key = (len(data_url), zlib.crc32(data_url.encode("ascii", "ignore")))
    if key in _logo_cache:
        return _logo_cache[key]
    image = None
    try:
        head, _, body = data_url.partition(",")
        raw = base64.b64decode(body)
        if "image/jpeg" in head and raw[:2] == b"\xff\xd8":
            image = _jpeg(raw)
        elif "image/png" in head and raw[:8] == b"\x89PNG\r\n\x1a\n":
            image = _png(raw)
    except (binascii.Error, ValueError, struct.error, zlib.error, IndexError):
        image = None
    if len(_logo_cache) > 16:
        _logo_cache.clear()
    _logo_cache[key] = image
    return image


# ---------------------------------------------------------------------------
# The page
# ---------------------------------------------------------------------------
class _Page:
    def __init__(self):
        self.ops: List[bytes] = []
        self.links: List[Tuple[float, float, float, float, str]] = []

    def text(self, x, y, value, size=9.0, bold=False, align="left", gray=0.0, rgb=None):
        if align == "right":
            x -= text_width(value, size, bold)
        escaped = _latin(value).replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
        ink = f"{rgb[0]:g} {rgb[1]:g} {rgb[2]:g} rg" if rgb else f"{gray:g} g"
        self.ops.append(
            f"BT /F{2 if bold else 1} {size:g} Tf {ink} {x:.2f} {y:.2f} Td ".encode("ascii") + b"(" + escaped + b") Tj ET"
        )

    def rule(self, x1, x2, y, width=0.5, gray=0.85):
        self.ops.append(f"{gray:g} G {width:g} w {x1:.2f} {y:.2f} m {x2:.2f} {y:.2f} l S".encode("ascii"))

    def box(self, x, y, w, h, rgb):
        self.ops.append(f"{rgb[0]:g} {rgb[1]:g} {rgb[2]:g} rg {x:.2f} {y:.2f} {w:.2f} {h:.2f} re f".encode("ascii"))

    def image(self, x, y, w, h):
        self.ops.append(f"q {w:.2f} 0 0 {h:.2f} {x:.2f} {y:.2f} cm /Logo Do Q".encode("ascii"))


def _stream(extra: str, data: bytes) -> bytes:
    return f"<< {extra} /Length {len(data)} >>\nstream\n".encode("ascii") + data + b"\nendstream"


def _uri(value: str) -> str:
    safe = "".join(ch for ch in value if 32 < ord(ch) < 127)
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build(invoice: dict, logo: str = "") -> bytes:
    """The PDF for one invoice. `invoice` is the payload the invoices module hands out."""
    symbol = invoice.get("currency") or "$"
    seller = invoice.get("seller") or {}
    number = invoice.get("number") or ""
    paid = invoice.get("status") == "paid"
    void = invoice.get("status") == "void"
    total = int(invoice.get("total_cents") or 0)
    owing = 0 if paid or void else total
    due_text = long_date(invoice.get("due_on"))
    if void:
        headline = "Void"
    elif paid:
        headline = f"{money(total, symbol)} paid" + (f" {long_date(invoice['paid_on'])}" if invoice.get("paid_on") else "")
    else:
        headline = f"{money(total, symbol)} due {due_text}"

    page = _Page()
    page.box(0, PAGE_H - 5, PAGE_W, 5, BAND)
    page.text(LEFT, 742, "Invoice", size=20, bold=True)

    image = read_logo(logo)
    if image:
        height = 34.0
        width = min(height * image.width / image.height, 150.0)
        height = width * image.height / image.width
        x, y = RIGHT - width, 764 - height
        if image.light:
            x -= 8
            page.box(x - 8, y - 6, width + 16, height + 12, TILE)
        page.image(x, y, width, height)

    y = 712.0
    for label, value in (("Invoice number", number), ("Date of issue", long_date(invoice.get("issued_on"))), ("Date due", due_text)):
        page.text(LEFT, y, label, bold=True)
        page.text(LEFT + 78, y, value, bold=label == "Invoice number")
        y -= 13.5

    y -= 14
    top = y
    page.text(LEFT, y, seller.get("name") or "", bold=True)
    y -= 13.5
    for line in [ln for ln in str(seller.get("address") or "").splitlines() if ln.strip()][:5] + [seller.get("phone") or "", seller.get("email") or ""]:
        if not str(line).strip():
            continue
        for part in wrap(line, 200, 9)[:2]:
            page.text(LEFT, y, part)
            y -= 13.5
    bill_y = top
    page.text(280, bill_y, "Bill to", bold=True)
    bill_y -= 13.5
    for line in (invoice.get("bill_name") or "", invoice.get("bill_email") or ""):
        for part in wrap(line, 290, 9)[:2] if str(line).strip() else []:
            page.text(280, bill_y, part)
            bill_y -= 13.5
    y = min(y, bill_y) - 18

    page.text(LEFT, y, headline, size=14, bold=True)
    y -= 22
    pay_url = (seller.get("pay_url") or "").strip()
    if pay_url and owing:
        label = "Pay online"
        width = text_width(label, 9, True)
        page.text(LEFT, y, label, bold=True, rgb=LINK)
        page.ops.append(f"{LINK[0]:g} {LINK[1]:g} {LINK[2]:g} RG 0.6 w {LEFT:.2f} {y - 1.5:.2f} m {LEFT + width:.2f} {y - 1.5:.2f} l S".encode("ascii"))
        page.links.append((LEFT, y - 3, LEFT + width, y + 8, pay_url))
        y -= 22
    y -= 14

    qty_x, unit_x = 420.0, 500.0
    page.text(LEFT, y, "Description", size=8)
    page.text(qty_x, y, "Qty", size=8, align="right")
    page.text(unit_x, y, "Unit price", size=8, align="right")
    page.text(RIGHT, y, "Amount", size=8, align="right")
    y -= 7
    page.rule(LEFT, RIGHT, y, width=1, gray=0)
    y -= 15
    for item in (invoice.get("items") or [])[:MAX_ITEMS]:
        qty = int(item.get("qty") or 1)
        unit = int(item.get("unit_cents") or 0)
        lines = wrap(item.get("description") or "", qty_x - LEFT - 40, 9)[:3]
        page.text(LEFT, y, lines[0] if lines else "")
        page.text(qty_x, y, str(qty), align="right")
        page.text(unit_x, y, money(unit, symbol), align="right")
        page.text(RIGHT, y, money(unit * qty, symbol), align="right")
        y -= 12.5
        for line in lines[1:]:
            page.text(LEFT, y, line)
            y -= 12.5
        y -= 7

    y -= 4
    rows = [("Subtotal", int(invoice.get("subtotal_cents") or 0), False)]
    if int(invoice.get("tax_cents") or 0):
        rows.append((invoice.get("tax_label") or "Tax", int(invoice["tax_cents"]), False))
    rows += [("Total", total, False), ("Amount due", owing, True)]
    for label, cents, bold in rows:
        page.rule(306, RIGHT, y + 11)
        page.text(306, y - 2, label, bold=bold)
        page.text(RIGHT, y - 2, money(cents, symbol), bold=bold, align="right")
        y -= 22

    page.rule(LEFT, RIGHT, 62)
    page.text(LEFT, 44, f"{number} · {headline}", size=8, gray=MUTED)
    page.text(RIGHT, 44, "Page 1 of 1", size=8, align="right", gray=MUTED)

    # Objects: catalog, pages, page, content, two fonts, then the logo and any link.
    objects: List[bytes] = []
    resources = "/Font << /F1 5 0 R /F2 6 0 R >>"
    extra: List[bytes] = []
    next_id = 7
    if image:
        logo_id = next_id
        next_id += 1
        mask_ref = ""
        if image.mask is not None:
            mask_ref = f" /SMask {next_id} 0 R"
            next_id += 1
        space = "/DeviceGray" if image.colors == 1 else "/DeviceRGB"
        extra.append(_stream(
            f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} /ColorSpace {space} "
            f"/BitsPerComponent 8 /Filter {image.filter_name}{mask_ref}", image.data,
        ))
        if image.mask is not None:
            extra.append(_stream(
                f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} /ColorSpace /DeviceGray "
                "/BitsPerComponent 8 /Filter /FlateDecode", image.mask,
            ))
        resources += f" /XObject << /Logo {logo_id} 0 R >>"
    annots = ""
    if page.links:
        refs = []
        for x1, y1, x2, y2, target in page.links:
            refs.append(f"{next_id} 0 R")
            extra.append((
                f"<< /Type /Annot /Subtype /Link /Rect [{x1:.2f} {y1:.2f} {x2:.2f} {y2:.2f}] /Border [0 0 0] "
                f"/A << /S /URI /URI ({_uri(target)}) >> >>"
            ).encode("ascii"))
            next_id += 1
        annots = f" /Annots [{' '.join(refs)}]"
    content = zlib.compress(b"\n".join(page.ops))
    title = _latin(f"Invoice {number}").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    objects.append((
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] /Contents 4 0 R "
        f"/Resources << {resources} >>{annots} >>"
    ).encode("ascii"))
    objects.append(_stream("/Filter /FlateDecode", content))
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    objects += extra
    info_id = len(objects) + 1
    objects.append(b"<< /Title (" + title + b") /Producer (wourkout) >>")

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for index, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n".encode("ascii") + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode("ascii") + b"0000000000 65535 f \n"
    for offset in offsets:
        out += f"{offset:010d} 00000 n \n".encode("ascii")
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R /Info {info_id} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii")
    return bytes(out)
