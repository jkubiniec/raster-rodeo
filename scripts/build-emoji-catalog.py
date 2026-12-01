#!/usr/bin/env python3
"""Rebuild the local emoji catalog. Usage: python3 scripts/build-emoji-catalog.py --cache /tmp/plate-emoji"""
import argparse
import hashlib
import json
import re
import subprocess
import tarfile
import xml.etree.ElementTree as ET
from collections import Counter
from html import escape
from pathlib import Path

TW = 'b6b55fef1e8636b540a6d016a4729ca8cdf2e60b'
NOTO = 'e20cbc2bbec1926686be9f9bee7d1d2cfa1fea0e'
UNICODE = 'https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt'
UNICODE_SHA = '8f3735cda1f92a779d78af67cf86066bb1f07143dc22f2ac29394d9bc57ab21a'
TW_URL = 'https://github.com/jdecked/twemoji/releases/tag/v17.0.3'
NOTO_URL = 'https://github.com/googlefonts/noto-emoji/releases/tag/v2026-09-24-unicode18_0'
ATTRIBUTION = (
    'Twemoji v17.0.3 by Twitter, Inc. and Twemoji contributors (' + TW_URL + '), '
    'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). '
    'Noto Emoji Unicode 18.0 by Google and contributors (' + NOTO_URL + '), '
    'Apache 2.0 (https://www.apache.org/licenses/LICENSE-2.0). '
    'Unicode Emoji 18.0 data © Unicode, Inc. (https://www.unicode.org/license.txt). '
    'Plate Rights normalized and repackaged the vectors, measured their colors, and arranged them in this composition.'
)
ROOT = Path(__file__).resolve().parent.parent
SVG = '{http://www.w3.org/2000/svg}'
XLINK = '{http://www.w3.org/1999/xlink}'
GRAPHICS = set('g path circle ellipse polygon polyline line rect defs clipPath use linearGradient radialGradient stop'.split())
ATTRS = set('fill stroke d transform fill-rule fill-opacity clip-rule clip-path clipPathUnits opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-width stroke-opacity x y x1 y1 x2 y2 cx cy dx dy r rx ry points width height gradientTransform gradientUnits offset stop-color stop-opacity overflow'.split())
REF = re.compile(r'url\(\s*#([\w.:-]+)\s*\)')
STANDARD = re.compile(r'^([A-F0-9 ]+);\s*(fully-qualified|component)\s*#\s*\S+ E[.0-9]+ (.+)$')


def download(url, path):
    if not path.is_file():
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(path.name + '.part')
        subprocess.run(['curl', '-fsSL', '--retry', '3', url, '-o', str(temporary)], check=True)
        temporary.replace(path)
    return path


def sources(cache):
    unicode = download(UNICODE, cache / 'emoji-test.txt')
    if hashlib.sha256(unicode.read_bytes()).hexdigest() != UNICODE_SHA:
        raise ValueError('The Unicode source differs from the pinned release.')
    tw = cache / ('twemoji-' + TW)
    if not (tw / 'LICENSE-GRAPHICS').is_file():
        archive = download('https://codeload.github.com/jdecked/twemoji/tar.gz/' + TW, cache / 'twemoji.tar.gz')
        with tarfile.open(archive) as tar:
            for member in tar:
                if member.isfile() and re.fullmatch(r'twemoji-' + TW + r'/(?:LICENSE-GRAPHICS|assets/svg/[a-f0-9-]+\.svg)', member.name):
                    dest = cache / member.name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(tar.extractfile(member).read())
    return unicode, tw


def drawing(filename, emoji_id):
    root = ET.parse(filename).getroot()
    ids = {}
    for element in root.iter():
        if element.tag.startswith(SVG) and element.tag[len(SVG):] in GRAPHICS and 'id' in element.attrib:
            name = element.get('id')
            if name in ids:
                raise ValueError(f'Duplicate local ID in {filename}: {name}')
            ids[name] = f'emoji-{emoji_id}-{len(ids)}'

    def element_xml(node):
        if not node.tag.startswith(SVG):
            return ''  # Illustrator includes non-rendering proprietary authoring data.
        tag = node.tag[len(SVG):]
        if tag not in GRAPHICS:
            raise ValueError(f'Unexpected SVG element {tag} in {filename}')
        attrs = dict(node.attrib)
        for declaration in attrs.pop('style', '').split(';'):
            if ':' in declaration:
                key, value = declaration.split(':', 1)
                attrs[key.strip()] = value.strip()
        output = []
        for key, value in attrs.items():
            if key == 'id':
                value = ids[value]
            elif key in ('href', XLINK + 'href'):
                if not value.startswith('#'):
                    raise ValueError('External artwork dependency: ' + value)
                key, value = 'href', '#' + ids[value[1:]]
            elif key in ATTRS:
                value = ' '.join(value.split())
                if 'url(' in value:
                    value = REF.sub(lambda match: 'url(#' + ids[match[1]] + ')', value)
                    if not re.fullmatch(r'url\(#[\w-]+\)', value):
                        raise ValueError('Unexpected paint reference: ' + value)
            elif key.startswith('{') or key == 'enable-background':
                continue
            else:
                raise ValueError(f'Unexpected SVG attribute {key} in {filename}')
            output.append(' ' + key + '="' + escape(value, quote=True) + '"')
        children = ''.join(element_xml(child) for child in node)
        return '<' + tag + ''.join(output) + ('>' + children + '</' + tag + '>' if children else '/>')

    inner = ''.join(element_xml(child) for child in root)
    x, y, w, h = map(float, root.attrib['viewBox'].replace(',', ' ').split())
    if (x, y, w, h) != (0, 0, 36, 36):
        scale = min(36 / w, 36 / h)
        tx, ty = (36 - w * scale) / 2 - x * scale, (36 - h * scale) / 2 - y * scale
        inner = f'<g transform="matrix({scale:g} 0 0 {scale:g} {tx:g} {ty:g})">{inner}</g>'
    return inner


def save_json(filename, data):
    filename.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def build(cache, output):
    unicode, tw = sources(cache)
    by_id = {item.stem: item for item in (tw / 'assets/svg').glob('*.svg')}
    by_codepoints = {key.replace('-fe0f', ''): name for key, name in by_id.items()}
    if len(by_id) != len(by_codepoints):
        raise ValueError('Ambiguous variation selector aliases in the source release.')
    group = None
    entries, chunks, counts = [], {}, Counter()
    for line in unicode.read_text(encoding='utf-8').splitlines():
        if line.startswith('# group: '):
            group = line[9:]
        match = STANDARD.match(line)
        if not match:
            continue
        key = '-'.join(f'{int(cp, 16):x}' for cp in match[1].split())
        art = by_id.get(key) or by_codepoints.get(key.replace('-fe0f', ''))
        artist = 'twemoji'
        if not art:
            artist = 'noto'
            file = 'emoji_u' + key.replace('-fe0f', '').replace('-', '_') + '.svg'
            art = download('https://raw.githubusercontent.com/googlefonts/noto-emoji/' + NOTO + '/2D/svg/' + file, cache / 'noto' / file)
        counts[artist] += 1
        chunk = 'art/' + format(len(entries) // 64, '02d') + '.json'
        chunks.setdefault(chunk, {})[key] = drawing(art, key)
        entries.append({'id': key, 'name': match[3], 'group': group, 'source': artist, 'chunk': chunk})
    if len(entries) != 3972 or counts != {'twemoji': 3953, 'noto': 19}:
        raise ValueError(f'Incomplete pinned catalog: {len(entries)} entries, {counts}')
    (output / 'art').mkdir(parents=True, exist_ok=True)
    for name, chunk in chunks.items():
        save_json(output / name, chunk)
    manifest = {'version': '18.0', 'viewBox': [0, 0, 36, 36], 'attribution': ATTRIBUTION,
                'sources': {'unicode': UNICODE, 'twemoji': TW_URL, 'noto': NOTO_URL}, 'entries': entries}
    save_json(cache / 'manifest.json', manifest)
    if not (cache / 'node_modules/@resvg/resvg-js/package.json').is_file():
        subprocess.run(['npm', 'install', '--prefix', str(cache), '--ignore-scripts', '--no-audit',
                        '--no-fund', '@resvg/resvg-js@2.6.2'], check=True)
    print(f'Measuring {len(entries)} vector drawings in {len(chunks)} chunks', flush=True)
    subprocess.run(['node', str(ROOT / 'scripts/measure-emoji-art.cjs'), str(cache), str(output),
                    str(cache / 'manifest.json')], check=True)

    license_files = [
        ('Twemoji graphics license', tw / 'LICENSE-GRAPHICS'),
        ('Noto authors', download('https://raw.githubusercontent.com/googlefonts/noto-emoji/' + NOTO + '/AUTHORS', cache / 'Noto-AUTHORS.txt')),
        ('Noto artwork license', download('https://www.apache.org/licenses/LICENSE-2.0.txt', cache / 'Apache-2.0.txt')),
        ('Unicode data license', download('https://www.unicode.org/license.txt', cache / 'Unicode-LICENSE.txt'))]
    summary = ('Plate Rights offline emoji artwork\n\n' + ATTRIBUTION + '\n\n'
               'The Unicode 18.0 emoji-test.txt lists 3,963 fully-qualified emoji and 9 standalone components. '
               'All 3,972 are included. Minimally-qualified and unqualified presentation forms share their canonical drawing.\n'
               + UNICODE + '\n\n'
               'Twemoji v17.0.3 supplies 3,953 drawings.\n' + TW_URL + '\nSource commit ' + TW + '\n'
               'Noto Emoji v2026-09-24-unicode18_0 supplies 19 Unicode 18.0 additions. Its 2D SVG artwork is distributed under Apache License 2.0.\n'
               + NOTO_URL + '\nSource commit ' + NOTO + '\nhttps://github.com/googlefonts/noto-emoji/blob/' + NOTO + '/README.md#license\n\n'
               'Plate Rights removed editor metadata, rewrote local SVG identifiers, and fit the original artwork to a 36-unit canvas. '
               'Colors retain their source values. Catalog RGB is the sRGB average weighted by rendered alpha on a transparent 64-pixel square. '
               'Coverage is the fraction of the square covered by ink, including partial transparency. '
               'Compositions select, resize and position this artwork.\n')
    combined = summary + ''.join('\n\n' + title + '\n\n' + file.read_text() for title, file in license_files)
    (output / 'NOTICE.txt').write_text(combined, encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', required=True, type=Path, help='External directory for pinned input data and the build-time rasterizer')
    parser.add_argument('--output', default=ROOT / 'dist/assets/emoji', type=Path)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    build(args.cache.resolve(), args.output.resolve())
