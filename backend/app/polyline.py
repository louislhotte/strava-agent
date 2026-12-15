"""Google / Strava precision-5 encoded polyline helpers."""

from __future__ import annotations

from collections.abc import Iterable, Sequence


def _encode_value(value: int) -> str:
    v = ~(value << 1) if value < 0 else value << 1
    chunks: list[str] = []
    while v >= 0x20:
        chunks.append(chr((0x20 | (v & 0x1F)) + 63))
        v >>= 5
    chunks.append(chr(v + 63))
    return "".join(chunks)


def encode_polyline(coords: Iterable[Sequence[float]]) -> str:
    """Encode ``[(lat, lng), ...]`` into a precision-5 polyline string."""
    out: list[str] = []
    prev_lat = prev_lng = 0
    for lat, lng in coords:
        e5_lat = round(lat * 1e5)
        e5_lng = round(lng * 1e5)
        out.append(_encode_value(e5_lat - prev_lat))
        out.append(_encode_value(e5_lng - prev_lng))
        prev_lat, prev_lng = e5_lat, e5_lng
    return "".join(out)


def decode_polyline(encoded: str) -> list[tuple[float, float]]:
    """Decode a precision-5 polyline string into ``[(lat, lng), ...]``."""
    coords: list[tuple[float, float]] = []
    index = lat = lng = 0
    length = len(encoded)
    while index < length:
        deltas: list[int] = []
        for _ in range(2):
            shift = result = 0
            while True:
                if index >= length:
                    raise ValueError(f"Truncated polyline at character {index}")
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lng += deltas[1]
        coords.append((lat / 1e5, lng / 1e5))
    return coords
