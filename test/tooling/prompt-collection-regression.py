#!/usr/bin/env python3
"""Independent CLI mutation controls. Run with Python 3.9+, npm and Git.

Optional --upstream and --madewell select complete offline Git mirrors.
Otherwise clone each public source once, sharing it across child invocations.
No baseline Git checkout, private paths or checker imports are used. JSON lines
retain every child's full output; the final summary and exit status are binding.
"""
import argparse
import collections
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile

COLLECTION = 'dossiers/method-library/PROMPT-COLLECTION.md'
ORIGINAL = 'dossiers/method-library/sources/b21bd6b9-pasted-text.txt'
ORIGIN_METADATA = 'dossiers/method-library/sources/PROVENANCE.json'
REPOSITORIES = {
    'upstream': 'https://github.com/jcbbge/agent-core-public.git',
    'madewell': 'https://github.com/jcbbge/madewell.git',
}


def replace(root, path, old, new):
    target = root / path
    text = target.read_text()
    if text.count(old) != 1:
        raise ValueError('Mutation target must occur exactly once: ' + old)
    target.write_text(text.replace(old, new))


def metadata(root, path, change):
    target = root / path
    data = json.loads(target.read_text())
    change(data)
    target.write_text(json.dumps(data, indent=2) + '\n')


def corrupt(root, path):
    target = root / path
    data = bytearray(target.read_bytes())
    index = next(i for i, value in enumerate(data) if 65 <= value <= 90 or 97 <= value <= 122)
    data[index] = ord('X') if data[index] != ord('X') else ord('Y')
    target.write_bytes(data)


def row_change(root, phase, change):
    target = root / COLLECTION
    lines = target.read_text().splitlines(keepends=True)
    indices = [i for i, line in enumerate(lines)
               if line.startswith('| ') and ('**' + phase + '** |') in line]
    if len(indices) != 1:
        raise ValueError('Expected exactly one phase row: ' + phase)
    i = indices[0]
    updated = change(lines[i])
    if updated == lines[i]:
        raise ValueError('Mutation did not alter phase row: ' + phase)
    lines[i] = updated
    target.write_text(''.join(lines))


def slot(root, value):
    def change(line):
        cells = line.split('|')
        cells[-2] = value
        return '|'.join(cells)
    row_change(root, 'Landing', change)


def cases():
    result = []

    def add(name, mutate, expected, diagnostic):
        result.append((name, mutate, expected, diagnostic))

    add('pristine-export', lambda root: None, True, '')
    add('additional-explicit-gap', lambda root: row_change(
        root, 'Planning', lambda line: line.replace(
            'Sourced: difficult dependencies and failure/recovery examples',
            'Gap: no distinct authored recipe selected in this fixture')), True, '')
    add('original-same-size', lambda root: corrupt(root, ORIGINAL), False, 'Original attachment')
    add('original-extra-newline', lambda root: (root / ORIGINAL).write_bytes(
        (root / ORIGINAL).read_bytes() + b'\n'), False, 'Original attachment')
    for field, value in [('bytes', 6605), ('sha256', '0' * 64)]:
        add('original-metadata-' + field, lambda root, f=field, v=value: metadata(
            root, ORIGIN_METADATA, lambda data: data.__setitem__(f, v)), False, 'Original attachment')

    def self_consistent(root):
        corrupt(root, ORIGINAL)
        data = (root / ORIGINAL).read_bytes()
        metadata(root, ORIGIN_METADATA, lambda document: document.update(
            bytes=len(data), sha256=hashlib.sha256(data).hexdigest()))

    add('original-self-consistent-tamper', self_consistent, False, 'Original attachment')
    for name, old, new, diagnostic in [
        ('missing-local-file', '../../brainstorm/skills/brainstorm/SKILL.md)',
         '../../brainstorm/skills/brainstorm/MISSING.md)', 'local link'),
        ('missing-local-heading', 'madewell-discovering/SKILL.md#effort-and-return)',
         'madewell-discovering/SKILL.md#missing-acceptance-heading)', 'heading'),
        ('missing-support-reference', 'references/ground-rumen.md)',
         'references/missing-ground-rumen.md)', 'local link'),
        ('floating-upstream', '/blob/d3de5228c176d916a37da248cd95e60079e1df2d/LICENSE)',
         '/blob/main/LICENSE)', 'immutable'),
        ('short-upstream-pin', '/blob/d3de5228c176d916a37da248cd95e60079e1df2d/LICENSE)',
         '/blob/d3de522/LICENSE)', 'immutable'),
        ('missing-upstream-object', '/primitives/skills/verify-then-write/SKILL.md)',
         '/primitives/skills/verify-then-write/MISSING.md)', 'Git source lookup'),
        ('effort-header', '| Light | Focused | Deep |', '| Light | Standard | Deep |', 'header'),
    ]:
        add(name, lambda root, a=old, b=new: replace(root, COLLECTION, a, b), False, diagnostic)
    add('missing-phase-row', lambda root: row_change(root, 'Planning', lambda line: ''), False, 'eight')
    add('duplicate-phase-row', lambda root: row_change(root, 'Planning', lambda line: line + line), False, 'eight')
    add('same-count-duplicate-phase', lambda root: row_change(
        root, 'Verification', lambda line: line.replace('**Verification**', '**Planning**')), False, 'Phase row')
    add('unknown-phase', lambda root: row_change(
        root, 'Planning', lambda line: line.replace('**Planning**', '**Unknown**')), False, 'Phase row')
    add('delivery-child-detached', lambda root: row_change(
        root, 'Ideation', lambda line: line.replace('↳ ', '')), False, 'Delivery relationship')
    for name, value in [('blank-slot', ' '), ('unknown-slot', ' Unknown: unexplained '), ('empty-gap', ' Gap: ')]:
        add(name, lambda root, v=value: slot(root, v), False, 'Effort slot')
    add('missing-slot-cell', lambda root: row_change(
        root, 'Landing', lambda line: '|'.join(line.split('|')[:-2]) + '|\n'), False, 'Phase row')
    for directory, skill, support in [
        ('brainstorm', 'skills/ablation/SKILL.md', 'skills/brainstorm/references/effort.md'),
        ('skills/method-library', 'madewell-planning/SKILL.md',
         'madewell-working/references/ground-rumen.md'),
    ]:
        prefix = directory.replace('/', '-')
        inventory = directory + '/PROVENANCE.json'
        for label, relative in [('skill', skill), ('support', support)]:
            add(prefix + '-corrupt-' + label, lambda root, p=directory + '/' + relative: corrupt(root, p),
                False, 'Source bytes')
        for field, value, diagnostic in [
            ('bytes', 1, 'byte count'), ('sha256', '0' * 64, 'SHA-256'),
            ('gitBlob', '0' * 40, 'Git blob'), ('sourcePath', 'primitives/skills/missing.md', 'source path'),
        ]:
            # Select a real skill, not the separately represented MIT notice.
            def edit(root, p=inventory, f=field, v=value, target=skill):
                def change(data):
                    entry = next(item for item in data['files'] if item['path'] == target)
                    entry[f] = v
                metadata(root, p, change)
            add(prefix + '-metadata-' + field, edit, False, diagnostic)
        add(prefix + '-floating-inventory', lambda root, p=inventory: metadata(
            root, p, lambda data: data.update(revision='main')), False, 'Pinned source provenance')
        add(prefix + '-removed-entry', lambda root, p=inventory: metadata(
            root, p, lambda data: data['files'].pop()), False, 'entry count')
        add(prefix + '-duplicate-entry', lambda root, p=inventory: metadata(
            root, p, lambda data: data['files'].append(data['files'][0])), False, 'entry count')
        add(prefix + '-same-count-duplicate', lambda root, p=inventory: metadata(
            root, p, lambda data: data['files'].__setitem__(-1, dict(data['files'][0]))),
            False, 'incomplete or duplicated')
        add(prefix + '-missing-notice', lambda root, p=directory + '/LICENSE.agent-core': (root / p).unlink(),
            False, 'source file is missing')
        add(prefix + '-corrupt-notice', lambda root, p=directory + '/LICENSE.agent-core': corrupt(root, p),
            False, 'Source bytes')
    return result


def fingerprint(root):
    return {path.relative_to(root).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in root.rglob('*') if path.is_file()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--upstream', type=pathlib.Path)
    parser.add_argument('--madewell', type=pathlib.Path)
    args = parser.parse_args()
    source = pathlib.Path(__file__).resolve().parents[2]
    with tempfile.TemporaryDirectory(prefix='prompt-collection-regression-') as temporary:
        workspace = pathlib.Path(temporary)
        mirrors = {}
        for name, url in REPOSITORIES.items():
            supplied = getattr(args, name)
            mirrors[name] = supplied.resolve() if supplied else workspace / (name + '.git')
            if not supplied:
                subprocess.run(['git', 'clone', '--quiet', '--mirror', url, str(mirrors[name])],
                               check=True, timeout=180)
        template = workspace / 'template'
        shutil.copytree(source, template, ignore=shutil.ignore_patterns(
            '.git', '.amp', 'node_modules', '__pycache__'))
        outcomes = []
        pristine_ok = False
        for name, mutate, expected, diagnostic in cases():
            fixture = workspace / 'fixture'
            shutil.copytree(template, fixture)
            try:
                original = fingerprint(fixture)
                mutate(fixture)
                before = fingerprint(fixture)
                if name != 'pristine-export' and before == original:
                    raise ValueError('Mutation did not alter fixture: ' + name)
                command = ['npm', 'run', '--silent', 'check:prompts', '--',
                           '--upstream', str(mirrors['upstream']), '--madewell', str(mirrors['madewell'])]
                child = subprocess.run(command, cwd=fixture, capture_output=True, text=True, timeout=90)
                unchanged = before == fingerprint(fixture)
                try:
                    response = json.loads(child.stdout)
                except ValueError:
                    response = {}
                if expected:
                    matched = child.returncode == 0 and response.get('ok') is True
                    matched = matched and response.get('phaseRows') == 8 and response.get('effortSlots') == 24
                    if name == 'additional-explicit-gap':
                        matched = matched and response.get('coverage', {}).get('Gap', 0) >= 3
                else:
                    matched = (child.returncode == 1 and response.get('ok') is False
                               and isinstance(response.get('context'), dict) and bool(response.get('next'))
                               and diagnostic.lower() in response.get('message', '').lower())
                if name == 'pristine-export':
                    pristine_ok = matched and unchanged
                status = 'pass' if matched and unchanged and (expected or pristine_ok) else 'fail'
                if not expected and matched and unchanged and not pristine_ok:
                    status = 'observed-rejection-without-passing-control'
                outcome = dict(case=name, expected='pass' if expected else 'reject', status=status,
                               exit=child.returncode, unchanged=unchanged, command=command,
                               stdout=child.stdout, stderr=child.stderr)
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                outcome = dict(case=name, status='fail', error=str(error))
            finally:
                shutil.rmtree(fixture)
            outcomes.append(outcome)
            print(json.dumps(outcome), flush=True)
        counts = dict(collections.Counter(item['status'] for item in outcomes))
        success = all(item['status'] == 'pass' for item in outcomes)
        print(json.dumps(dict(ok=success, cases=len(outcomes), counts=counts,
                              pristineControl=pristine_ok)), flush=True)
        return 0 if success else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, subprocess.SubprocessError) as error:
        print(json.dumps(dict(ok=False, error='regression_setup_failed', message=str(error))), flush=True)
        sys.exit(1)
