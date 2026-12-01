#!/usr/bin/env python3
"""Collection integrity, adapted from the original scoped collection checker.

No prompt execution or semantic quality evaluation. Python 3.9+ and Git only.
"""
import argparse
import collections
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import tempfile
import unicodedata
from urllib.parse import unquote, urlsplit

ORIGINAL_SHA256 = 'dfc2c1b90bba7a68773d64528f883567f6d0cdf0440adf60ebbbf4ec8c2634a3'
UPSTREAM = 'https://github.com/jcbbge/agent-core-public'
MADEWELL = 'https://github.com/jcbbge/madewell'
PINS = {'brainstorm': '9addbffae9d600f40dd334ad97bb24c6b0a0c7b7',
        'skills/method-library': '5343e335ff8e82ba66e97ea8a0394aa06c50f3a1'}
ATTRIBUTION = 'https://felixrieseberg.com/how-to-be-more-ambitious-a-tutorial-for-humans-with-models/'


class MadeWellError(Exception):
    def __init__(self, message, **context):
        super().__init__(message)
        self.context = context


def require(condition, message, **context):
    if not condition:
        raise MadeWellError(message, **context)


def git(repo, *args):
    result = subprocess.run(['git', '-C', str(repo), *args], capture_output=True)
    require(result.returncode == 0, 'Git source lookup failed.', repository=str(repo),
            operation=list(args), diagnostic=result.stderr.decode(errors='replace').strip())
    return result.stdout


def local(base, path):
    require(isinstance(path, str) and bool(path), 'A source path is required.', path=path)
    relative = pathlib.PurePosixPath(path)
    require(not relative.is_absolute() and '..' not in relative.parts,
            'Source inventory path must stay inside its collection.', path=path)
    target = base / path
    require(target.resolve().is_relative_to(base.resolve()) and target.is_file(),
            'Referenced source file is missing or escapes its collection.', path=str(target))
    require(not any(part.is_symlink() for part in [target, *target.parents] if part != base.parent),
            'Source inventory must use ordinary files, not symlinks.', path=str(target))
    return target


def anchors(text):
    # The collection uses ATX headings and inline links. Match GitHub's duplicate suffixes.
    result, counts = set(), collections.Counter()
    for title in re.findall(r'^#{1,6} (.+?)\s*#*$', text, re.M):
        title = re.sub(r'!?\[([^\]]+)\]\([^)]+\)', r'\1', title).strip().lower()
        title = ''.join(c for c in title if c in '-_ ' or unicodedata.category(c)[0] in 'LN').replace(' ', '-')
        suffix = '' if counts[title] == 0 else f'-{counts[title]}'
        counts[title] += 1
        result.add(title + suffix)
    return result


def check(root, upstream, madewell):
    collection = root / 'dossiers/method-library/PROMPT-COLLECTION.md'
    metadata_path = collection.parent / 'sources/PROVENANCE.json'
    metadata = json.loads(metadata_path.read_text())
    require(metadata['kind'] == 'preserved-prompt-source' and metadata['schemaVersion'] == 1,
            'Invalid attachment provenance schema.', path=str(metadata_path))
    require(metadata['path'] == 'b21bd6b9-pasted-text.txt', 'Original attachment path changed.', path=metadata['path'])
    saved = local(metadata_path.parent, metadata['path']).read_bytes()
    require(len(saved) == metadata['bytes'] == 6604 and
            hashlib.sha256(saved).hexdigest() == metadata['sha256'] == ORIGINAL_SHA256,
            'Original attachment bytes or provenance changed.', path=str(metadata_path), source=metadata['path'])
    require(metadata['phase'] is None and metadata['effort'] is None and
            metadata['fileIsUnmodified'] is True and metadata['activeBindingChanged'] is False,
            'Original attachment must remain unmodified, unassigned and inactive.', path=str(metadata_path))
    require(metadata['source']['kind'] == 'user-attachment' and metadata['source']['url'] ==
            'https://ampcode.com/user-content/attachments/b21bd6b9fc5ded0c9e453689ad030617b2d2899308f7e6c06d30f2b2182a9f1b-pasted-text.txt',
            'Original attachment source identity changed.', path=str(metadata_path))

    total = 0
    for name, revision in PINS.items():
        base = root / name
        inventory = json.loads((base / 'PROVENANCE.json').read_text())
        require(inventory['kind'] == 'pinned-source-inventory' and inventory['schemaVersion'] == 1 and
                inventory['repository'] == UPSTREAM and inventory['revision'] == revision and
                inventory['filesAreUnmodified'] is True,
                'Pinned source provenance changed; refresh requires deliberate review.', collection=name)
        notice = inventory['license']
        require(notice['path'] == 'LICENSE.agent-core', 'Source notice path changed.', collection=name)
        local(base, notice['path'])
        entries = inventory['files']
        paths = [entry['path'] for entry in entries]
        require(len(entries) == (62 if name == 'brainstorm' else 21),
                'Pinned source inventory entry count changed.', collection=name, entries=len(entries))
        actual = {path.relative_to(base).as_posix() for path in base.rglob('*')
                  if path.is_file() and path.relative_to(base).parts[0] in
                  (['skills'] if name == 'brainstorm' else inventory['skills'])}
        # The method-library snapshot lists its notice both here and in `license`;
        # Brainstorm keeps the notice only in `license`. Preserve both source formats.
        if name == 'skills/method-library':
            actual.add(notice['path'])
        require(len(set(paths)) == len(paths) and set(paths) == actual,
                'Source inventory is incomplete or duplicated.', collection=name,
                missing=sorted(actual - set(paths)), extra=sorted(set(paths) - actual))
        skill_names = {path.parts[1] if name == 'brainstorm' else path.parts[0]
                       for path in map(pathlib.PurePosixPath, paths) if str(path) != notice['path']}
        require(len(set(inventory['skills'])) == len(inventory['skills']) and
                set(inventory['skills']) == skill_names,
                'Skill inventory does not match source files.', collection=name)
        for entry in [*entries, inventory['license']]:
            path = entry['path']
            data = local(base, path).read_bytes()
            source_path = entry.get('sourcePath', 'LICENSE' if path == notice['path'] else None)
            expected_path = 'LICENSE' if path == notice['path'] else ('primitives/' + path if name == 'brainstorm' else 'primitives/skills/' + path)
            require(source_path == expected_path,
                    'Unexpected upstream source path.', collection=name, path=path, sourcePath=source_path)
            source = f'{revision}:{source_path}'
            require(data == git(upstream, 'show', source) and hashlib.sha256(data).hexdigest() == entry['sha256'],
                    'Source bytes or SHA-256 differ from pinned upstream.', collection=name, path=path)
            if entry is not inventory['license'] or 'bytes' in entry:
                require(len(data) == entry['bytes'], 'Source byte count differs.', collection=name, path=path)
            if entry is not inventory['license'] or 'gitBlob' in entry:
                require(git(upstream, 'rev-parse', source).decode().strip() == entry['gitBlob'],
                        'Source Git blob differs.', collection=name, path=path)
            if 'mode' in entry:
                require(git(upstream, 'ls-tree', revision, source_path).decode().split()[0] == entry['mode'],
                        'Source Git mode differs.', collection=name, path=path)
        total += len(entries)

    links = 0
    for document in (collection, collection.with_name('README.md')):
        for href in re.findall(r'\[[^\]]*\]\(([^)]+)\)', document.read_text()):
            url = urlsplit(href)
            if not url.scheme and not url.netloc:
                target = (document.parent / unquote(url.path)).resolve()
                require(target.is_relative_to(root) and target.is_file(),
                        'Broken or escaping local link.', document=str(document), href=href)
                body = target.read_text() if url.fragment else None
            elif url.scheme == 'https' and url.netloc == 'github.com':
                parts = url.path.strip('/').split('/')
                require(len(parts) >= 4 and parts[:2] in [['jcbbge', 'madewell'], ['jcbbge', 'agent-core-public']],
                        'Unrecognized source repository.', document=str(document), href=href)
                kind, revision = parts[2:4]
                require(re.fullmatch('[0-9a-f]{40}', revision) is not None,
                        'Source links require an immutable full revision.', document=str(document), href=href)
                repo = upstream if parts[1] == 'agent-core-public' else madewell
                if kind in ('blob', 'tree'):
                    path = unquote('/'.join(parts[4:]).rstrip('/'))
                    object_name = f'{revision}:{path}'
                    object_type = git(repo, 'cat-file', '-t', object_name).decode().strip()
                    require(object_type == ('blob' if kind == 'blob' else 'tree'),
                            'Source link object type differs.', href=href)
                    body = git(repo, 'show', object_name).decode() if url.fragment and kind == 'blob' else None
                else:
                    require(kind == 'commit', 'Unrecognized GitHub source link.', href=href)
                    git(repo, 'cat-file', '-e', f'{revision}^{{commit}}')
                    body = None
            else:
                require(href == ATTRIBUTION, 'Unrecognized external reference.', document=str(document), href=href)
                body = None
            if url.fragment:
                require(body is not None and unquote(url.fragment) in anchors(body),
                        'Broken heading reference.', document=str(document), href=href)
            links += 1

    text = collection.read_text()
    header = '| Phase / enclosing relationship | Existing source | Light | Focused | Deep |'
    require(text.count(header) == 1, 'Phase/effort inventory header is missing or duplicated.', expected=header)
    table = text.split(header, 1)[1].split('\n\n', 1)[0]
    lines = table.strip().splitlines()
    require(lines and re.fullmatch(r'\|(?:\s*:?-+:?\s*\|){5}', lines[0]),
            'Malformed phase inventory separator.', header=header)
    rows = [line.split('|')[1:-1] for line in lines[1:]]
    expected = ['Brainstorm', 'Discovery', 'Delivery', 'Ideation', 'Planning', 'Implementation', 'Verification', 'Landing']
    require(len(rows) == len(expected), 'Phase inventory requires eight ordered rows.', rows=len(rows))
    counts = collections.Counter()
    for row, name in zip(rows, expected):
        require(len(row) == 5 and row[0].strip() == ('↳ ' if name in expected[3:7] else '') + f'**{name}**',
                'Phase row or enclosing Delivery relationship is invalid.', phase=name, row=row)
        require(bool(re.search(r'\[[^\]]+\]\([^)]+\)', row[1])), 'Phase requires a source reference.', phase=name)
        for effort, cell in zip(['Light', 'Focused', 'Deep'], row[2:]):
            match = re.fullmatch(r'\s*(Sourced|Conditional source|Gap):\s*(\S.*?)\s*', cell)
            require(match is not None, 'Effort slot requires an explained source status or explicit gap.',
                    phase=name, effort=effort, cell=cell)
            counts[match[1]] += 1
    require(all(label in text for label in ['**Core**', '**Domain packs**', '**Project packs**']),
            'Core, domain and project collection boundaries must remain explicit.')
    return {'ok': True, 'sourceFiles': total, 'links': links, 'phaseRows': len(rows),
            'effortSlots': sum(counts.values()), 'coverage': dict(counts), 'originalBytes': len(saved),
            'limits': ['Integrity, not prompt quality or runtime activation.',
                       'Attribution URL retained, not fetched; other links resolve from local files or pinned Git objects.']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2], help='Collection repository/export root')
    parser.add_argument('--upstream', type=pathlib.Path, help='Offline agent-core-public Git repository containing the referenced revisions')
    parser.add_argument('--madewell', type=pathlib.Path, help='Offline MadeWell Git repository containing historical linked revisions')
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix='madewell-prompt-check-') as temp:
            repos = []
            for supplied, name, url in [(args.upstream, 'upstream', UPSTREAM), (args.madewell, 'madewell', MADEWELL)]:
                repo = supplied.resolve() if supplied else pathlib.Path(temp) / name
                if not supplied:
                    result = subprocess.run(['git', 'clone', '--quiet', '--bare', url + '.git', str(repo)], capture_output=True)
                    require(result.returncode == 0, 'Cannot fetch pinned public source history.', repository=url,
                            diagnostic=result.stderr.decode(errors='replace').strip())
                repos.append(repo)
            print(json.dumps(check(args.root.resolve(), *repos)))
        return 0
    except (MadeWellError, OSError, ValueError, KeyError, TypeError, IndexError) as error:
        print(json.dumps({'ok': False, 'error': 'prompt_collection_invalid', 'message': str(error),
                          'context': getattr(error, 'context', {'kind': type(error).__name__}),
                          'next': [{'run': 'npm run check:prompts -- --help',
                                    'why': 'Repair the named collection/reference or supply complete offline Git mirrors; do not rewrite preserved sources to silence an integrity failure.'}]}))
        return 1


if __name__ == '__main__':
    sys.exit(main())
