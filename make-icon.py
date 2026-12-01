from pathlib import Path
import struct
import zlib


def block(kind, data):
    return (struct.pack('!I', len(data)) + kind + data
            + struct.pack('!I', zlib.crc32(kind + data)))


def write_icon(name, background):
    pixels = bytearray()
    for y in range(128):
        pixels.append(0)
        for x in range(128):
            dx = max(25 - x, x - 102, 0)
            dy = max(25 - y, y - 102, 0)
            rgba = background if dx * dx + dy * dy <= 22 * 22 else (0, 0, 0, 0)
            arrow = (58 <= x <= 69 and 28 <= y <= 67
                     or 44 <= x <= 84 and 49 <= y <= 76 and abs(abs(x - 64) - (71 - y)) < 6)
            tray = (36 <= x <= 92 and 87 <= y <= 97
                    or (36 <= x <= 45 or 83 <= x <= 92) and 77 <= y <= 96)
            pixels.extend((255, 255, 255, 255) if arrow or tray else rgba)

    result = b'\x89PNG\r\n\x1a\n'
    result += block(b'IHDR', struct.pack('!IIBBBBB', 128, 128, 8, 6, 0, 0, 0))
    result += block(b'IDAT', zlib.compress(pixels, 9))
    result += block(b'IEND', b'')
    Path(__file__).with_name('extension').joinpath(name).write_bytes(result)


write_icon('icon.png', (31, 86, 120, 255))
write_icon('icon-inactive.png', (112, 112, 112, 255))
